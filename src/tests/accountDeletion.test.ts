import { describe, expect, it, vi } from 'vitest';
import {
  clearGuestLocalData,
  submitAccountDeletionRequest,
  validateDeletionRequest,
} from '@/lib/accountDeletion';
import {
  deleteUserStorageAndAccount,
  type AccountDeletionAdminAdapter,
  type StorageObjectEntry,
} from '../../server/src/lib/deleteAccount';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
  };
}

describe('Account deletion flows (synthetic data only)', () => {
  it('validates public deletion request inputs strictly', () => {
    expect(
      validateDeletionRequest({ name: 'A', email: 'test@example.com', confirmed: true }).ok,
    ).toBe(false);
    expect(
      validateDeletionRequest({ name: 'Test User', email: 'not-an-email', confirmed: true }).ok,
    ).toBe(false);
    expect(
      validateDeletionRequest({ name: 'Test User', email: 'test@example.com', confirmed: false }).ok,
    ).toBe(false);

    const ok = validateDeletionRequest({
      name: '  Synthetic   User  ',
      email: 'SYNTH@Example.COM',
      note: 'Used Google Sign-In',
      confirmed: true,
      userId: 'user-synth-1',
    });
    expect(ok.ok).toBe(true);
    expect(ok.sanitized?.name).toBe('Synthetic User');
    expect(ok.sanitized?.email).toBe('synth@example.com');
    expect(ok.sanitized?.subject).toBe('[Account Deletion Request]');
    expect(ok.sanitized?.message).toContain('SYNTH@Example.COM'.toLowerCase());
    expect(ok.sanitized?.message).toContain('Used Google Sign-In');
  });

  it('submits deletion request via API, falls back to Supabase direct insert when API unavailable, and never fakes success', async () => {
    // 1. Express API stores directly in database
    const okApi = await submitAccountDeletionRequest(
      { name: 'Synthetic User', email: 'synth@example.com', confirmed: true },
      {
        postApi: vi.fn().mockResolvedValue({ received: true, storedInDatabase: true }),
      },
    );
    expect(okApi).toEqual({ ok: true, method: 'api', storedInDatabase: true });

    // 2. API returns storedInDatabase=false without fallback -> honest failure
    const unconfigured = await submitAccountDeletionRequest(
      { name: 'Synthetic User', email: 'synth@example.com', confirmed: true },
      {
        postApi: vi.fn().mockResolvedValue({ received: true, storedInDatabase: false }),
      },
    );
    expect(unconfigured.ok).toBe(false);
    expect(unconfigured.storedInDatabase).toBe(false);

    // 3. Static SPA host where /api/contact 404s -> falls back to direct Supabase insert
    const directInsert = vi.fn().mockResolvedValue({ error: null });
    const fallbackOk = await submitAccountDeletionRequest(
      {
        name: 'Synthetic User',
        email: 'synth@example.com',
        confirmed: true,
        userId: null,
      },
      {
        postApi: vi.fn().mockRejectedValue(new Error('Request failed (404)')),
        insertSupabaseDirect: directInsert,
      },
    );
    expect(fallbackOk).toEqual({
      ok: true,
      method: 'supabase_direct',
      storedInDatabase: true,
    });
    expect(directInsert).toHaveBeenCalledWith(
      expect.objectContaining({
        user_id: null,
        email: 'synth@example.com',
        subject: '[Account Deletion Request]',
      }),
    );

    // 4. Both API and fallback fail -> honest error
    const bothFail = await submitAccountDeletionRequest(
      { name: 'Synthetic User', email: 'synth@example.com', confirmed: true },
      {
        postApi: vi.fn().mockRejectedValue(new Error('offline')),
        insertSupabaseDirect: vi.fn().mockResolvedValue({ error: { message: 'RLS denied' } }),
      },
    );
    expect(bothFail.ok).toBe(false);
    expect(bothFail.storedInDatabase).toBe(false);
    expect(bothFail.error).toContain('RLS denied');
  });

  it('fully deletes >100 paginated storage files, nested folders, owned contact_messages, and auth user without affecting other users', async () => {
    const files = new Set<string>();
    const targetUser = 'user-synth-a';
    const otherUser = 'user-synth-b';

    // 235 synthetic files directly under targetUser + 2 nested subfolder files + 2 files for otherUser
    for (let i = 0; i < 235; i += 1) {
      files.add(`${targetUser}/bill-${String(i).padStart(3, '0')}.jpg`);
    }
    files.add(`${targetUser}/2026/receipt-1.jpg`);
    files.add(`${targetUser}/2026/receipt-2.jpg`);
    files.add(`${otherUser}/keep-me-1.jpg`);
    files.add(`${otherUser}/keep-me-2.jpg`);

    const contactRows = [
      { id: 'c1', user_id: targetUser, subject: 'Question' },
      { id: 'c2', user_id: otherUser, subject: 'Other Question' },
      { id: 'c3', user_id: null, subject: '[Account Deletion Request]' },
    ];
    const deletedAuthUsers: string[] = [];

    const fakeAdmin: AccountDeletionAdminAdapter = {
      storage: {
        from: (bucket) => {
          expect(bucket).toBe('bill-uploads');
          return {
            list: async (prefix, opts) => {
              const limit = opts?.limit ?? 100;
              const offset = opts?.offset ?? 0;
              const folderSet = new Set<string>();
              const entries: StorageObjectEntry[] = [];
              const norm = prefix.replace(/\/+$/, '') + '/';

              for (const path of Array.from(files).sort()) {
                if (!path.startsWith(norm)) continue;
                const rest = path.slice(norm.length);
                const slash = rest.indexOf('/');
                if (slash !== -1) {
                  const folderName = rest.slice(0, slash);
                  if (!folderSet.has(folderName)) {
                    folderSet.add(folderName);
                    entries.push({ name: folderName, id: null });
                  }
                } else {
                  entries.push({ name: rest, id: `id-${path}` });
                }
              }

              return { data: entries.slice(offset, offset + limit), error: null };
            },
            remove: async (paths) => {
              for (const p of paths) files.delete(p);
              return { data: paths, error: null };
            },
          };
        },
      },
      from: (table) => {
        expect(table).toBe('contact_messages');
        return {
          delete: () => ({
            eq: async (col, val) => {
              expect(col).toBe('user_id');
              for (let i = contactRows.length - 1; i >= 0; i -= 1) {
                if (contactRows[i]!.user_id === val) {
                  contactRows.splice(i, 1);
                }
              }
              return { error: null };
            },
          }),
        };
      },
      auth: {
        admin: {
          deleteUser: async (uid) => {
            deletedAuthUsers.push(uid);
            return { error: null };
          },
        },
      },
    };

    const result = await deleteUserStorageAndAccount(fakeAdmin, targetUser);
    expect(result).toEqual({
      deleted: true,
      userId: targetUser,
      removedStorageFiles: 237,
    });
    expect(Array.from(files).sort()).toEqual([
      `${otherUser}/keep-me-1.jpg`,
      `${otherUser}/keep-me-2.jpg`,
    ]);
    expect(contactRows).toEqual([
      { id: 'c2', user_id: otherUser, subject: 'Other Question' },
      { id: 'c3', user_id: null, subject: '[Account Deletion Request]' },
    ]);
    expect(deletedAuthUsers).toEqual([targetUser]);
  });

  it('clears all local Guest data keys without deleting authenticated keys', () => {
    const storage = createMemoryStorage();
    storage.setItem('paisabachao-v2-guest', '{"profile":{"id":"guest"}}');
    storage.setItem('paisabachao-v3-ui-prefs:guest', '{"hideAmounts":true}');
    storage.setItem('paisabachao-v3-review-drafts:guest', '[{"id":"d1"}]');
    storage.setItem('paisabachao-v3-review-approved-refs:guest', '["ref1"]');
    storage.setItem('paisabachao-notified-keys:guest', '["bill:1:2026-12-31"]');
    storage.setItem('paisabachao-v3-user-cache:user-other', '{"profile":{"id":"user-other"}}');

    clearGuestLocalData(storage);

    expect(storage.getItem('paisabachao-v2-guest')).toBeNull();
    expect(storage.getItem('paisabachao-v3-ui-prefs:guest')).toBeNull();
    expect(storage.getItem('paisabachao-v3-review-drafts:guest')).toBeNull();
    expect(storage.getItem('paisabachao-v3-review-approved-refs:guest')).toBeNull();
    expect(storage.getItem('paisabachao-notified-keys:guest')).toBeNull();
    expect(storage.getItem('paisabachao-v3-user-cache:user-other')).not.toBeNull();
  });

  it('rejects invalid user IDs and propagates backend deletion errors', async () => {
    const failingAdmin: AccountDeletionAdminAdapter = {
      storage: {
        from: () => ({
          list: async () => ({ data: [], error: null }),
          remove: async () => ({ data: [], error: null }),
        }),
      },
      from: () => ({
        delete: () => ({
          eq: async () => ({ error: null }),
        }),
      }),
      auth: {
        admin: {
          deleteUser: async () => ({ error: { message: 'admin delete failed' } }),
        },
      },
    };

    await expect(deleteUserStorageAndAccount(failingAdmin, '../etc')).rejects.toThrow(
      'Invalid user ID',
    );
    await expect(deleteUserStorageAndAccount(failingAdmin, 'user-synth-x')).rejects.toThrow(
      'admin delete failed',
    );
  });
});
