export interface StorageObjectEntry {
  name: string;
  id?: string | null;
}

export interface StorageBucketAdapter {
  list: (
    path: string,
    options?: { limit?: number; offset?: number },
  ) => Promise<{ data: StorageObjectEntry[] | null; error: { message: string } | null }>;
  remove: (
    paths: string[],
  ) => Promise<{ data: unknown; error: { message: string } | null }>;
}

export interface AccountDeletionAdminAdapter {
  storage: {
    from: (bucket: string) => StorageBucketAdapter;
  };
  from: (table: string) => {
    delete: () => {
      eq: (column: string, value: string) => PromiseLike<{ error: { message: string } | null }>;
    };
  };
  auth: {
    admin: {
      deleteUser: (userId: string) => Promise<{ error: { message: string } | null }>;
    };
  };
}

export interface AccountDeletionResult {
  deleted: true;
  userId: string;
  removedStorageFiles: number;
}

const STORAGE_PAGE_SIZE = 100;
const MAX_STORAGE_PAGES_PER_PREFIX = 500;
const MAX_FOLDERS = 200;

/**
 * Recursively lists and removes all objects under `bill-uploads/<userId>/` with pagination.
 * Folders in Supabase Storage list entries have `id == null`.
 */
async function purgeUserStorageBucket(
  bucket: StorageBucketAdapter,
  userId: string,
): Promise<number> {
  const prefixes: string[] = [userId];
  const visited = new Set<string>();
  let totalRemoved = 0;

  while (prefixes.length > 0 && visited.size < MAX_FOLDERS) {
    const prefix = prefixes.shift()!;
    if (visited.has(prefix)) continue;
    visited.add(prefix);

    let offset = 0;
    for (let page = 0; page < MAX_STORAGE_PAGES_PER_PREFIX; page += 1) {
      const { data: entries, error: listError } = await bucket.list(prefix, {
        limit: STORAGE_PAGE_SIZE,
        offset,
      });
      if (listError) {
        throw new Error(`Failed to list storage objects under "${prefix}": ${listError.message}`);
      }
      if (!entries || entries.length === 0) break;

      const filePaths: string[] = [];
      for (const entry of entries) {
        const cleanName = (entry.name || '').trim();
        if (!cleanName || cleanName === '.' || cleanName === '..') continue;
        const fullPath = `${prefix}/${cleanName}`;
        if (entry.id === null) {
          if (!visited.has(fullPath) && !prefixes.includes(fullPath)) {
            prefixes.push(fullPath);
          }
        } else {
          filePaths.push(fullPath);
        }
      }

      if (filePaths.length === 0) {
        if (entries.length < STORAGE_PAGE_SIZE) break;
        offset += entries.length;
        continue;
      }

      const { error: removeError } = await bucket.remove(filePaths);
      if (removeError) {
        throw new Error(`Failed to delete storage objects under "${prefix}": ${removeError.message}`);
      }
      totalRemoved += filePaths.length;

      if (entries.length < STORAGE_PAGE_SIZE) break;
    }
  }

  return totalRemoved;
}

/**
 * Deletes a user's private bill uploads (paginated), any contact messages tied to their
 * authenticated `user_id`, and finally the `auth.users` account (which cascades to
 * `public.profiles` and all user-owned tables).
 * Unauthenticated deletion/contact inquiries (`user_id IS NULL`) remain untouched until
 * manually processed and purged.
 */
export async function deleteUserStorageAndAccount(
  adminClient: AccountDeletionAdminAdapter,
  rawUserId: string,
): Promise<AccountDeletionResult> {
  const userId = rawUserId.trim();
  if (!userId || userId.includes('/') || userId.includes('..')) {
    throw new Error('Invalid user ID for account deletion.');
  }

  const removedStorageFiles = await purgeUserStorageBucket(
    adminClient.storage.from('bill-uploads'),
    userId,
  );

  const { error: contactError } = await adminClient
    .from('contact_messages')
    .delete()
    .eq('user_id', userId);
  if (contactError) {
    throw new Error(`Failed to delete account contact messages: ${contactError.message}`);
  }

  const { error: deleteError } = await adminClient.auth.admin.deleteUser(userId);
  if (deleteError) {
    throw new Error(deleteError.message);
  }

  return { deleted: true, userId, removedStorageFiles };
}
