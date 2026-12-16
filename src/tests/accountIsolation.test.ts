import { describe, expect, it } from 'vitest';
import {
  buildCloudLoadFallbackState,
  createBlankAccountState,
  isCacheOwnedByUser,
  RequestScopeGuard,
} from '@/lib/accountIsolation';
import { createDefaultAppState } from '@/lib/migrationV1';
import { loadUserScopedCache, saveUserScopedCache } from '@/lib/offlineSync';
import type { ExpenseEntry } from '@/types/domain';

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

const makeExpense = (id: string, description: string, amount: number): ExpenseEntry => ({
  id,
  description,
  amount,
  category: 'Grocery',
  memberLabel: 'Me',
  date: '2026-12-16',
  visibility: 'private',
  isRecurring: false,
});

describe('account isolation and stale cloud response protection', () => {
  it('never leaks Guest expenses when a signed-in user cloud load fails', () => {
    const guestState = createDefaultAppState();
    guestState.profile.id = 'guest';
    guestState.expenses = [makeExpense('g-1', 'Guest Secret Milk', 65)];
    guestState.incomes = [
      { id: 'gi-1', source: 'Guest Salary', amount: 50000, frequency: 'monthly', receivedDate: '2026-12-01' },
    ];

    const fallback = buildCloudLoadFallbackState({
      currentState: guestState,
      isVerifiedSameAccount: false,
      userId: 'user-b',
      email: 'b@example.com',
      fallbackName: 'User B',
      fallbackAvatar: null,
    });

    expect(fallback.profile.id).toBe('user-b');
    expect(fallback.profile.email).toBe('b@example.com');
    expect(fallback.profile.name).toBe('User B');
    expect(fallback.profile.monthlyBudget).toBe(0);
    expect(fallback.profile.monthlyBudgets).toEqual({});
    expect(fallback.expenses).toEqual([]);
    expect(fallback.incomes).toEqual([]);
    expect(fallback.goals).toEqual([]);
  });

  it('never leaks previous signed-in account expenses when another user cloud load fails', () => {
    const userAState = createBlankAccountState({
      userId: 'user-a',
      email: 'a@example.com',
      name: 'User A',
      avatarUrl: null,
    });
    userAState.expenses = [makeExpense('a-1', 'User A Rent', 18000)];

    // Even if caller mistakenly passed isVerifiedSameAccount=true, profile.id mismatch blocks reuse
    const fallback = buildCloudLoadFallbackState({
      currentState: userAState,
      isVerifiedSameAccount: true,
      userId: 'user-b',
      email: 'b@example.com',
      fallbackName: 'User B',
      fallbackAvatar: null,
    });

    expect(fallback.profile.id).toBe('user-b');
    expect(fallback.expenses).toEqual([]);
  });

  it('does not reuse unverified state even if profile.id matches', () => {
    const unverifiedState = createBlankAccountState({
      userId: 'user-a',
      email: 'a@example.com',
      name: 'User A',
      avatarUrl: null,
    });
    unverifiedState.expenses = [makeExpense('stale-1', 'Unverified Expense', 500)];

    const fallback = buildCloudLoadFallbackState({
      currentState: unverifiedState,
      isVerifiedSameAccount: false,
      userId: 'user-a',
      email: 'a@example.com',
      fallbackName: 'User A',
      fallbackAvatar: null,
    });

    expect(fallback.expenses).toEqual([]);
    expect(fallback.profile.monthlyBudget).toBe(0);
  });

  it('reuses verified same-account state when a refresh cloud load fails', () => {
    const verifiedUserA = createBlankAccountState({
      userId: 'user-a',
      email: 'a@example.com',
      name: 'User A',
      avatarUrl: null,
    });
    verifiedUserA.expenses = [makeExpense('a-1', 'Verified Groceries', 420)];
    verifiedUserA.profile.monthlyBudget = 20000;

    const fallback = buildCloudLoadFallbackState({
      currentState: verifiedUserA,
      isVerifiedSameAccount: true,
      userId: 'user-a',
      email: 'a@example.com',
      fallbackName: 'User A Updated',
      fallbackAvatar: 'https://example.com/avatar.png',
    });

    expect(fallback.profile.id).toBe('user-a');
    expect(fallback.profile.name).toBe('User A Updated');
    expect(fallback.profile.avatarUrl).toBe('https://example.com/avatar.png');
    expect(fallback.profile.monthlyBudget).toBe(20000);
    expect(fallback.expenses).toHaveLength(1);
    expect(fallback.expenses[0]?.description).toBe('Verified Groceries');
  });

  it('ignores late responses after logout or account switch via RequestScopeGuard', () => {
    const guard = new RequestScopeGuard('user-a');
    const userAToken = guard.capture();
    expect(guard.isCurrent(userAToken)).toBe(true);

    // Simulate logout -> Guest
    guard.reset('guest');
    expect(guard.isCurrent(userAToken)).toBe(false);

    // Simulate new request in Guest, then switch to User B
    const guestToken = guard.capture();
    guard.reset('user-b');
    expect(guard.isCurrent(guestToken)).toBe(false);
    expect(guard.isCurrent(userAToken)).toBe(false);

    // Simulate re-login as User A after User B: old User A token MUST remain invalid
    guard.reset('user-a');
    expect(guard.isCurrent(userAToken)).toBe(false);

    const newUserAToken = guard.capture();
    expect(guard.isCurrent(newUserAToken)).toBe(true);

    // Explicit invalidate (e.g., manual retry overriding an in-flight request)
    const retryToken = guard.invalidate();
    expect(guard.isCurrent(newUserAToken)).toBe(false);
    expect(guard.isCurrent(retryToken)).toBe(true);
  });

  it('rejects cached snapshots whose profile.id does not strictly match userId', () => {
    const storage = createMemoryStorage();
    const userA = createBlankAccountState({
      userId: 'user-a',
      email: 'a@example.com',
      name: 'User A',
      avatarUrl: null,
    });
    userA.expenses = [makeExpense('a-1', 'Private', 100)];

    // Tampered / cross-account cache placed under user-b key
    saveUserScopedCache('user-b', userA, storage);
    expect(loadUserScopedCache('user-b', storage)).toBeNull();
    expect(isCacheOwnedByUser(userA, 'user-b')).toBe(false);

    // Guest cache is never valid for a signed-in user
    const guest = createDefaultAppState();
    saveUserScopedCache('user-b', guest, storage);
    expect(loadUserScopedCache('user-b', storage)).toBeNull();
    expect(isCacheOwnedByUser(guest, 'guest')).toBe(false);

    // Legitimate same-account cache is accepted
    saveUserScopedCache('user-a', userA, storage);
    const loaded = loadUserScopedCache('user-a', storage);
    expect(loaded?.expenses).toHaveLength(1);
    expect(loaded?.profile.id).toBe('user-a');
  });
});
