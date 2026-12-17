import type { AppDataState, BackupHistoryRecord, BackupSettings } from '@/types/domain';
import { DEFAULT_TIMEZONE } from './format';

export const BACKUP_PAYLOAD_SCHEMA_VERSION = 4;

export interface SanitizedBackupPayload {
  schemaVersion: number;
  exportedAt: string;
  backupScope: 'server_synced' | 'device_local';
  recordCounts: Record<string, number>;
  data: AppDataState;
}

const SECRET_KEY_PATTERN =
  /(password|passwd|secret|token|refresh_?token|access_?token|api_?key|service_?role|authorization|private_?key|passphrase)/i;

function stripSecretsDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripSecretsDeep(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SECRET_KEY_PATTERN.test(k)) continue;
      out[k] = stripSecretsDeep(v);
    }
    return out as T;
  }
  return value;
}

export function buildBackupFilename(now = new Date(), timeZone = DEFAULT_TIMEZONE): string {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).formatToParts(now);
    const get = (t: string) => parts.find((p) => p.type === t)?.value || '00';
    return `PaisaBachao_${get('year')}-${get('month')}-${get('day')}_${get('hour')}${get('minute')}${get('second')}.pbbackup`;
  } catch {
    const iso = now.toISOString().replace(/[:]/g, '').replace('T', '_').slice(0, 17);
    return `PaisaBachao_${iso}.pbbackup`;
  }
}

export function buildSanitizedBackupPayload(
  state: AppDataState,
  backupScope: 'server_synced' | 'device_local',
  now = new Date(),
): SanitizedBackupPayload {
  const cleanData = stripSecretsDeep(state);
  const recordCounts: Record<string, number> = {
    expenses: cleanData.expenses.length,
    incomes: cleanData.incomes.length,
    categories: cleanData.categories.length,
    accounts: (cleanData.accounts ?? []).length,
    udharEntries: (cleanData.udharEntries ?? []).length,
    recurringRules: (cleanData.recurringRules ?? []).length,
    goals: cleanData.goals.length,
    billReminders: cleanData.billReminders.length,
    shoppingItems: cleanData.shoppingItems.length,
  };
  return {
    schemaVersion: BACKUP_PAYLOAD_SCHEMA_VERSION,
    exportedAt: now.toISOString(),
    backupScope,
    recordCounts,
    data: cleanData,
  };
}

export function previewBackupRestore(
  incoming: SanitizedBackupPayload,
  current: AppDataState,
): {
  exportedAt: string;
  schemaVersion: number;
  recordCounts: Record<string, number>;
  newExpensesCount: number;
  skippedDuplicateExpenses: number;
  newUdharCount: number;
} {
  const expIds = new Set(current.expenses.map((e) => e.id));
  const expMutIds = new Set(
    current.expenses.map((e) => e.clientMutationId).filter((x): x is string => Boolean(x)),
  );
  let newExpensesCount = 0;
  let skippedDuplicateExpenses = 0;
  for (const e of incoming.data.expenses ?? []) {
    if (expIds.has(e.id) || (e.clientMutationId && expMutIds.has(e.clientMutationId))) {
      skippedDuplicateExpenses += 1;
    } else {
      newExpensesCount += 1;
    }
  }
  const udharIds = new Set((current.udharEntries ?? []).map((u) => u.id));
  const newUdharCount = (incoming.data.udharEntries ?? []).filter((u) => !udharIds.has(u.id)).length;
  return {
    exportedAt: incoming.exportedAt,
    schemaVersion: incoming.schemaVersion,
    recordCounts: incoming.recordCounts,
    newExpensesCount,
    skippedDuplicateExpenses,
    newUdharCount,
  };
}

function mergeById<T extends { id: string; clientMutationId?: string }>(
  existing: T[],
  incoming: T[],
): T[] {
  const seenIds = new Set(existing.map((x) => x.id));
  const seenMut = new Set(
    existing.map((x) => x.clientMutationId).filter((m): m is string => Boolean(m)),
  );
  const added: T[] = [];
  for (const item of incoming) {
    if (seenIds.has(item.id)) continue;
    if (item.clientMutationId && seenMut.has(item.clientMutationId)) continue;
    seenIds.add(item.id);
    if (item.clientMutationId) seenMut.add(item.clientMutationId);
    added.push(item);
  }
  return [...existing, ...added];
}

export function mergeBackupIntoState(
  current: AppDataState,
  incoming: AppDataState,
): AppDataState {
  return {
    ...current,
    categories: mergeById(current.categories, incoming.categories ?? []),
    incomes: mergeById(current.incomes, incoming.incomes ?? []),
    expenses: mergeById(current.expenses, incoming.expenses ?? []),
    goals: mergeById(current.goals, incoming.goals ?? []),
    billReminders: mergeById(current.billReminders, incoming.billReminders ?? []),
    billHistory: mergeById(current.billHistory, incoming.billHistory ?? []),
    shoppingLists: mergeById(current.shoppingLists, incoming.shoppingLists ?? []),
    shoppingItems: mergeById(current.shoppingItems, incoming.shoppingItems ?? []),
    wishlist: mergeById(current.wishlist, incoming.wishlist ?? []),
    rechargePlans: mergeById(current.rechargePlans, incoming.rechargePlans ?? []),
    offers: mergeById(current.offers, incoming.offers ?? []),
    accounts: mergeById(current.accounts ?? [], incoming.accounts ?? []),
    udharEntries: mergeById(current.udharEntries ?? [], incoming.udharEntries ?? []),
    recurringRules: mergeById(current.recurringRules ?? [], incoming.recurringRules ?? []),
    merchantCategoryRules: {
      ...(incoming.merchantCategoryRules ?? {}),
      ...(current.merchantCategoryRules ?? {}),
    },
  };
}

/**
 * Computes next scheduled backup timestamp safely across shorter months (e.g. Feb 28/29 for day 31).
 */
export function computeNextScheduledBackup(
  settings: Pick<BackupSettings, 'frequency' | 'preferredTime' | 'dayOfWeek' | 'dayOfMonth' | 'timezone'>,
  now = new Date(),
): string | null {
  if (settings.frequency === 'off' || settings.frequency === 'manual') return null;
  const [hhRaw, mmRaw] = (settings.preferredTime || '22:00').split(':').map(Number);
  const hh = Number.isFinite(hhRaw) ? Math.min(23, Math.max(0, hhRaw)) : 22;
  const mm = Number.isFinite(mmRaw) ? Math.min(59, Math.max(0, mmRaw)) : 0;

  // Approximate in Asia/Kolkata (+05:30) or UTC for deterministic scheduling
  const offsetMinutes = (settings.timezone || DEFAULT_TIMEZONE) === 'Asia/Kolkata' ? 330 : 0;
  const localNow = new Date(now.getTime() + offsetMinutes * 60_000);
  const year = localNow.getUTCFullYear();
  const month = localNow.getUTCMonth();
  const day = localNow.getUTCDate();

  let targetLocal: Date;
  if (settings.frequency === 'daily') {
    targetLocal = new Date(Date.UTC(year, month, day, hh, mm, 0));
    if (targetLocal.getTime() <= localNow.getTime()) {
      targetLocal = new Date(Date.UTC(year, month, day + 1, hh, mm, 0));
    }
  } else if (settings.frequency === 'weekly') {
    const targetDow = Math.min(6, Math.max(0, settings.dayOfWeek ?? 0));
    let delta = targetDow - localNow.getUTCDay();
    if (delta < 0) delta += 7;
    targetLocal = new Date(Date.UTC(year, month, day + delta, hh, mm, 0));
    if (targetLocal.getTime() <= localNow.getTime()) {
      targetLocal = new Date(Date.UTC(year, month, day + delta + 7, hh, mm, 0));
    }
  } else {
    const desiredDay = Math.min(31, Math.max(1, settings.dayOfMonth ?? 1));
    const maxThisMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    targetLocal = new Date(Date.UTC(year, month, Math.min(desiredDay, maxThisMonth), hh, mm, 0));
    if (targetLocal.getTime() <= localNow.getTime()) {
      const maxNextMonth = new Date(Date.UTC(year, month + 2, 0)).getUTCDate();
      targetLocal = new Date(Date.UTC(year, month + 1, Math.min(desiredDay, maxNextMonth), hh, mm, 0));
    }
  }

  return new Date(targetLocal.getTime() - offsetMinutes * 60_000).toISOString();
}

/**
 * Selects older app-created backups eligible for pruning after a newer verified backup succeeds.
 * Manual backups are NEVER auto-pruned.
 */
export function selectBackupsToPrune(
  history: BackupHistoryRecord[],
  settings: Pick<
    BackupSettings,
    'autoCleanup' | 'retentionDaily' | 'retentionWeekly' | 'retentionMonthly'
  >,
): BackupHistoryRecord[] {
  if (!settings.autoCleanup) return [];
  const toPrune: BackupHistoryRecord[] = [];

  const buckets: Array<{
    key: 'daily' | 'weekly' | 'monthly';
    keep: number;
  }> = [
    { key: 'daily', keep: Math.max(1, settings.retentionDaily || 7) },
    { key: 'weekly', keep: Math.max(1, settings.retentionWeekly || 4) },
    { key: 'monthly', keep: Math.max(1, settings.retentionMonthly || 12) },
  ];

  for (const b of buckets) {
    const verified = history
      .filter((r) => r.status === 'verified' && r.frequencyBucket === b.key)
      .sort((a, z) => z.createdAt.localeCompare(a.createdAt));
    if (verified.length > b.keep) {
      toPrune.push(...verified.slice(b.keep));
    }
  }

  return toPrune;
}
