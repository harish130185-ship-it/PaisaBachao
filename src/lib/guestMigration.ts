import type { AppDataState, ExpenseEntry, IncomeEntry, SavingsGoal, ShoppingItem } from '@/types/domain';
import { V2_GUEST_STORAGE_KEY } from './migrationV1';

export interface GuestMigrationPreview {
  hasData: boolean;
  newExpenses: ExpenseEntry[];
  duplicateExpensesCount: number;
  newIncomes: IncomeEntry[];
  duplicateIncomesCount: number;
  newGoals: SavingsGoal[];
  duplicateGoalsCount: number;
  newShoppingItems: ShoppingItem[];
  guestBudget: number;
  guestLanguage: AppDataState['profile']['preferredLanguage'];
}

const GUEST_MIGRATION_DISMISSED_KEY = 'paisabachao-guest-to-cloud-dismissed';

function expenseFingerprint(e: Pick<ExpenseEntry, 'date' | 'amount' | 'description' | 'category'>): string {
  return `${e.date}|${Math.round(e.amount * 100)}|${e.description.trim().toLowerCase()}|${e.category.trim().toLowerCase()}`;
}

function incomeFingerprint(i: Pick<IncomeEntry, 'receivedDate' | 'amount' | 'source'>): string {
  return `${i.receivedDate}|${Math.round(i.amount * 100)}|${i.source.trim().toLowerCase()}`;
}

export function loadPendingGuestDataForPreview(storage: Pick<Storage, 'getItem'> = localStorage): AppDataState | null {
  try {
    const raw = storage.getItem(V2_GUEST_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AppDataState;
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function isGuestMigrationDismissedForUser(
  userId: string,
  storage: Pick<Storage, 'getItem'> = localStorage,
): boolean {
  try {
    return storage.getItem(`${GUEST_MIGRATION_DISMISSED_KEY}:${userId}`) === 'true';
  } catch {
    return false;
  }
}

export function markGuestMigrationHandledForUser(
  userId: string,
  storage: Pick<Storage, 'setItem'> = localStorage,
): void {
  try {
    storage.setItem(`${GUEST_MIGRATION_DISMISSED_KEY}:${userId}`, 'true');
  } catch {
    // ignore
  }
}

/**
 * Computes an explicit, non-destructive preview of Guest -> Cloud Account migration,
 * identifying duplicates before writing anything to the user's cloud account.
 */
export function buildGuestToAccountPreview(
  guestState: AppDataState,
  cloudState: AppDataState,
): GuestMigrationPreview {
  const cloudExpSet = new Set(cloudState.expenses.map(expenseFingerprint));
  const newExpenses: ExpenseEntry[] = [];
  let duplicateExpensesCount = 0;

  for (const exp of guestState.expenses ?? []) {
    if (cloudExpSet.has(expenseFingerprint(exp))) {
      duplicateExpensesCount++;
    } else {
      newExpenses.push(exp);
    }
  }

  const cloudIncSet = new Set(cloudState.incomes.map(incomeFingerprint));
  const newIncomes: IncomeEntry[] = [];
  let duplicateIncomesCount = 0;

  for (const inc of guestState.incomes ?? []) {
    if (cloudIncSet.has(incomeFingerprint(inc))) {
      duplicateIncomesCount++;
    } else {
      newIncomes.push(inc);
    }
  }

  const cloudGoalTitles = new Set(cloudState.goals.map((g) => g.title.trim().toLowerCase()));
  const newGoals: SavingsGoal[] = [];
  let duplicateGoalsCount = 0;
  for (const g of guestState.goals ?? []) {
    if (cloudGoalTitles.has(g.title.trim().toLowerCase())) {
      duplicateGoalsCount++;
    } else {
      newGoals.push(g);
    }
  }

  const cloudItemNames = new Set(cloudState.shoppingItems.map((i) => i.name.trim().toLowerCase()));
  const newShoppingItems = (guestState.shoppingItems ?? []).filter(
    (it) => !cloudItemNames.has(it.name.trim().toLowerCase()),
  );

  const hasData =
    newExpenses.length > 0 ||
    newIncomes.length > 0 ||
    newGoals.length > 0 ||
    newShoppingItems.length > 0;

  return {
    hasData,
    newExpenses,
    duplicateExpensesCount,
    newIncomes,
    duplicateIncomesCount,
    newGoals,
    duplicateGoalsCount,
    newShoppingItems,
    guestBudget: guestState.profile?.monthlyBudget ?? 25000,
    guestLanguage: guestState.profile?.preferredLanguage ?? 'en',
  };
}
