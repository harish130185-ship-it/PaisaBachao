import { describe, expect, it } from 'vitest';
import { decryptBackupEnvelope, encryptBackupPayload } from '@/lib/backupCrypto';
import {
  buildBackupFilename,
  buildSanitizedBackupPayload,
  computeNextScheduledBackup,
  mergeBackupIntoState,
  previewBackupRestore,
  selectBackupsToPrune,
} from '@/lib/backupService';
import { createDefaultAppState } from '@/lib/migrationV1';
import type { BackupHistoryRecord } from '@/types/domain';

describe('backupCrypto (AES-256-GCM + SHA-256 integrity)', () => {
  it('round-trips encrypted backup payload cleanly across devices', async () => {
    const state = createDefaultAppState();
    state.expenses.push({
      id: 'exp-secret-test',
      description: 'Petrol',
      amount: 500,
      category: 'Fuel',
      memberLabel: 'Self',
      date: '2026-12-17',
      visibility: 'private',
      isRecurring: false,
    });
    const payload = buildSanitizedBackupPayload(state, 'device_local');
    const envelope = await encryptBackupPayload({
      plaintextJson: JSON.stringify(payload),
      passphrase: 'StrongRecoveryPassword123!',
      recordCounts: payload.recordCounts,
      backupScope: 'device_local',
    });

    const serialized = JSON.stringify(envelope);
    expect(serialized).not.toContain('Petrol');
    expect(envelope.cipher).toBe('AES-256-GCM');

    const restored = await decryptBackupEnvelope(serialized, 'StrongRecoveryPassword123!');
    const parsed = JSON.parse(restored.plaintextJson);
    expect(parsed.data.expenses[0].description).toBe('Petrol');
  });

  it('rejects wrong recovery passphrase and corrupted ciphertext', async () => {
    const payload = buildSanitizedBackupPayload(createDefaultAppState(), 'device_local');
    const envelope = await encryptBackupPayload({
      plaintextJson: JSON.stringify(payload),
      passphrase: 'CorrectPassword99!',
      recordCounts: payload.recordCounts,
      backupScope: 'device_local',
    });
    const serialized = JSON.stringify(envelope);

    await expect(decryptBackupEnvelope(serialized, 'WrongPassword99!')).rejects.toThrow(
      /Wrong recovery passphrase/i,
    );

    const tampered = JSON.stringify({
      ...envelope,
      checksumSha256: '00'.repeat(32),
    });
    await expect(decryptBackupEnvelope(tampered, 'CorrectPassword99!')).rejects.toThrow(
      /integrity checksum/i,
    );
  });
});

describe('backupService sanitization, scheduling, retention & merge', () => {
  it('strips secret keys/tokens/passwords from exported backup payload', () => {
    const state = createDefaultAppState() as unknown as Record<string, unknown>;
    state.oauthRefreshToken = 'super-secret-refresh-token';
    state.password = 'hunter2';
    state.apiKey = 'sk-live-123';
    const clean = buildSanitizedBackupPayload(state as never, 'server_synced');
    const raw = JSON.stringify(clean);
    expect(raw).not.toContain('super-secret-refresh-token');
    expect(raw).not.toContain('hunter2');
    expect(raw).not.toContain('sk-live-123');
  });

  it('prevents duplicate records on merge restore', () => {
    const current = createDefaultAppState();
    current.expenses = [
      {
        id: 'e1',
        clientMutationId: 'mut-1',
        description: 'Milk',
        amount: 60,
        category: 'Grocery',
        memberLabel: 'Self',
        date: '2026-12-17',
        visibility: 'private',
        isRecurring: false,
      },
    ];
    const incoming = createDefaultAppState();
    incoming.expenses = [
      { ...current.expenses[0]! },
      {
        id: 'e2',
        clientMutationId: 'mut-2',
        description: 'Petrol',
        amount: 500,
        category: 'Fuel',
        memberLabel: 'Self',
        date: '2026-12-17',
        visibility: 'private',
        isRecurring: false,
      },
    ];
    const payload = buildSanitizedBackupPayload(incoming, 'device_local');
    const preview = previewBackupRestore(payload, current);
    expect(preview.newExpensesCount).toBe(1);
    expect(preview.skippedDuplicateExpenses).toBe(1);
    const merged = mergeBackupIntoState(current, incoming);
    expect(merged.expenses).toHaveLength(2);
  });

  it('handles shorter months (Feb 28 for day 31) and formats IST backup filename', () => {
    const fileName = buildBackupFilename(new Date('2026-12-17T16:30:00.000Z'), 'Asia/Kolkata');
    expect(fileName).toMatch(/^PaisaBachao_2026-12-17_220000\.pbbackup$/);

    // Jan 31 23:00 IST -> next monthly day 31 clamps cleanly to Feb 28 2026!
    const next = computeNextScheduledBackup(
      {
        frequency: 'monthly',
        preferredTime: '22:00',
        dayOfWeek: 0,
        dayOfMonth: 31,
        timezone: 'Asia/Kolkata',
      },
      new Date('2026-01-31T18:00:00.000Z'),
    );
    expect(next).not.toBeNull();
    expect(next!.slice(0, 10)).toBe('2026-02-28');
  });

  it('prunes older daily backups beyond retention limit while never pruning manual backups', () => {
    const mk = (id: string, bucket: BackupHistoryRecord['frequencyBucket'], day: number): BackupHistoryRecord => ({
      id,
      backupScope: 'server_synced',
      frequencyBucket: bucket,
      fileName: `${id}.pbbackup`,
      sizeBytes: 1000,
      recordCounts: {},
      checksumSha256: 'abc',
      status: 'verified',
      createdAt: `2026-12-${String(day).padStart(2, '0')}T10:00:00.000Z`,
    });
    const history = [
      ...Array.from({ length: 9 }, (_, i) => mk(`d-${i + 1}`, 'daily', i + 1)),
      mk('m-1', 'manual', 1),
      mk('m-2', 'manual', 2),
    ];
    const pruned = selectBackupsToPrune(history, {
      autoCleanup: true,
      retentionDaily: 7,
      retentionWeekly: 4,
      retentionMonthly: 12,
    });
    expect(pruned.map((p) => p.id).sort()).toEqual(['d-1', 'd-2']);
  });
});
