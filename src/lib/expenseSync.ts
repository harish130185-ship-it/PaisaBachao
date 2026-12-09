import type { ExpenseEntry } from '@/types/domain';

export interface MutationResult {
  ok: boolean;
  error?: string;
}

export interface ExpenseCloudAdapter {
  insertExpense: (
    payload: {
      user_id: string;
      family_id: string | null;
      visibility: 'private' | 'family';
      description: string;
      amount: number;
      category: string;
      member_label: string;
      expense_date: string;
      is_recurring: boolean;
      recurrence_interval: 'daily' | 'weekly' | 'monthly' | 'yearly' | null;
      next_due_date: string | null;
      bill_storage_path: string | null;
      notes: string | null;
    },
  ) => Promise<{ id: string | null; error: string | null }>;
  updateExpense: (
    id: string,
    payload: {
      description?: string;
      amount?: number;
      category?: string;
      member_label?: string;
      expense_date?: string;
      visibility?: 'private' | 'family';
      family_id?: string | null;
      is_recurring?: boolean;
      recurrence_interval?: 'daily' | 'weekly' | 'monthly' | 'yearly' | null;
      next_due_date?: string | null;
      updated_at: string;
    },
  ) => Promise<{ updated: boolean; error: string | null }>;
  deleteExpense: (id: string) => Promise<{ deleted: boolean; error: string | null }>;
}

export async function syncAddExpense(params: {
  entry: ExpenseEntry;
  userId: string | null;
  familyGroupId: string | null;
  cloud: ExpenseCloudAdapter | null;
  applyState: (updater: (prev: ExpenseEntry[]) => ExpenseEntry[]) => void;
  persistGuest: (expenses: ExpenseEntry[]) => void;
}): Promise<MutationResult> {
  const { entry, userId, familyGroupId, cloud, applyState, persistGuest } = params;

  let nextSnapshot: ExpenseEntry[] = [];
  applyState((prev) => {
    nextSnapshot = [entry, ...prev];
    return nextSnapshot;
  });

  if (!userId || !cloud) {
    persistGuest(nextSnapshot);
    return { ok: true };
  }

  try {
    const res = await cloud.insertExpense({
      user_id: userId,
      family_id: entry.visibility === 'family' ? familyGroupId : null,
      visibility: entry.visibility,
      description: entry.description,
      amount: entry.amount,
      category: entry.category,
      member_label: entry.memberLabel,
      expense_date: entry.date,
      is_recurring: entry.isRecurring,
      recurrence_interval: entry.recurrenceInterval ?? null,
      next_due_date: entry.nextDueDate ?? null,
      bill_storage_path: entry.billStoragePath ?? null,
      notes: entry.notes ?? null,
    });

    if (res.error || !res.id) {
      applyState((prev) => prev.filter((e) => e.id !== entry.id));
      return { ok: false, error: res.error || 'Could not save expense to cloud.' };
    }

    const realId = res.id;
    applyState((prev) => prev.map((e) => (e.id === entry.id ? { ...e, id: realId } : e)));
    return { ok: true };
  } catch (err) {
    applyState((prev) => prev.filter((e) => e.id !== entry.id));
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Cloud save failed.',
    };
  }
}

export async function syncUpdateExpense(params: {
  id: string;
  patch: Partial<ExpenseEntry>;
  previousExpenses: ExpenseEntry[];
  userId: string | null;
  familyGroupId: string | null;
  cloud: ExpenseCloudAdapter | null;
  applyState: (updater: (prev: ExpenseEntry[]) => ExpenseEntry[]) => void;
  persistGuest: (expenses: ExpenseEntry[]) => void;
}): Promise<MutationResult> {
  const { id, patch, previousExpenses, userId, familyGroupId, cloud, applyState, persistGuest } =
    params;

  const previousItem = previousExpenses.find((e) => e.id === id);
  if (!previousItem) {
    return { ok: false, error: 'Expense not found.' };
  }

  const merged: ExpenseEntry = { ...previousItem, ...patch };
  let nextSnapshot: ExpenseEntry[] = [];
  applyState((prev) => {
    nextSnapshot = prev.map((e) => (e.id === id ? { ...e, ...patch } : e));
    return nextSnapshot;
  });

  if (!userId || !cloud) {
    persistGuest(nextSnapshot);
    return { ok: true };
  }

  try {
    const res = await cloud.updateExpense(id, {
      description: merged.description,
      amount: merged.amount,
      category: merged.category,
      member_label: merged.memberLabel,
      expense_date: merged.date,
      visibility: merged.visibility,
      family_id: merged.visibility === 'family' ? familyGroupId : null,
      is_recurring: merged.isRecurring,
      recurrence_interval: merged.recurrenceInterval ?? null,
      next_due_date: merged.nextDueDate ?? null,
      updated_at: new Date().toISOString(),
    });

    if (res.error || !res.updated) {
      applyState((prev) => prev.map((e) => (e.id === id ? previousItem : e)));
      return {
        ok: false,
        error: res.error || 'Could not update expense in cloud (no matching record or permission denied).',
      };
    }

    return { ok: true };
  } catch (err) {
    applyState((prev) => prev.map((e) => (e.id === id ? previousItem : e)));
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Cloud update failed.',
    };
  }
}

export async function syncDeleteExpense(params: {
  id: string;
  previousExpenses: ExpenseEntry[];
  userId: string | null;
  cloud: ExpenseCloudAdapter | null;
  applyState: (updater: (prev: ExpenseEntry[]) => ExpenseEntry[]) => void;
  persistGuest: (expenses: ExpenseEntry[]) => void;
}): Promise<MutationResult> {
  const { id, previousExpenses, userId, cloud, applyState, persistGuest } = params;

  const previousIndex = previousExpenses.findIndex((e) => e.id === id);
  if (previousIndex === -1) {
    return { ok: false, error: 'Expense not found.' };
  }
  const previousItem = previousExpenses[previousIndex];

  let nextSnapshot: ExpenseEntry[] = [];
  applyState((prev) => {
    nextSnapshot = prev.filter((e) => e.id !== id);
    return nextSnapshot;
  });

  if (!userId || !cloud) {
    persistGuest(nextSnapshot);
    return { ok: true };
  }

  const restore = () => {
    applyState((prev) => {
      if (prev.some((e) => e.id === previousItem.id)) return prev;
      const copy = [...prev];
      const idx = Math.min(previousIndex, copy.length);
      copy.splice(idx, 0, previousItem);
      return copy;
    });
  };

  try {
    const res = await cloud.deleteExpense(id);
    if (res.error || !res.deleted) {
      restore();
      return {
        ok: false,
        error: res.error || 'Could not delete expense from cloud (no matching record or permission denied).',
      };
    }
    return { ok: true };
  } catch (err) {
    restore();
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Cloud delete failed.',
    };
  }
}
