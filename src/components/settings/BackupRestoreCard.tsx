import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  CloudOff,
  Download,
  History,
  Lock,
  RefreshCw,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useData } from '@/context/DataContext';
import { decryptBackupEnvelope, encryptBackupPayload } from '@/lib/backupCrypto';
import {
  buildBackupFilename,
  buildSanitizedBackupPayload,
  computeNextScheduledBackup,
  mergeBackupIntoState,
  previewBackupRestore,
  selectBackupsToPrune,
  type SanitizedBackupPayload,
} from '@/lib/backupService';
import { exportTextFile } from '@/lib/fileExport';
import { createDefaultAppState } from '@/lib/migrationV1';
import type { BackupSettings } from '@/types/domain';

function formatBytes(bytes: number | null): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const BackupRestoreCard: React.FC = () => {
  const { user, session } = useAuth();
  const {
    data,
    updateBackupSettings,
    appendBackupLog,
    restoreAppDataSnapshot,
    restoreCloudMerge,
    pushToast,
  } = useData();

  const defaults = createDefaultAppState().backupSettings!;
  const settings: BackupSettings = {
    ...defaults,
    ...(data.backupSettings ?? {}),
  };
  const history = data.backupHistory ?? [];

  const [serverConfigured, setServerConfigured] = useState<boolean | null>(null);
  const [serverMessage, setServerMessage] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [restorePassphrase, setRestorePassphrase] = useState('');
  const [working, setWorking] = useState(false);

  const [pendingRestore, setPendingRestore] = useState<{
    payload: SanitizedBackupPayload;
    fileName: string;
    preview: ReturnType<typeof previewBackupRestore>;
  } | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/backup/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((json: { configured?: boolean; message?: string } | null) => {
        if (!active || !json) return;
        setServerConfigured(Boolean(json.configured));
        setServerMessage(json.message || '');
      })
      .catch(() => {
        if (!active) return;
        setServerConfigured(false);
        setServerMessage(
          'Backup server API is unreachable. Offline encrypted .pbbackup export and restore still work on this device.',
        );
      });
    return () => {
      active = false;
    };
  }, []);

  const nextScheduledIso = useMemo(
    () => computeNextScheduledBackup(settings),
    [settings],
  );

  const handleConnectDrive = async () => {
    if (!session?.access_token) {
      pushToast('Sign in to connect Google Drive backup.', 'error');
      return;
    }
    setWorking(true);
    try {
      const res = await fetch('/api/backup/oauth-url', {
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      const json = (await res.json()) as { url?: string; error?: string };
      if (!res.ok || !json.url) {
        pushToast(json.error || 'Google Drive OAuth is not configured on the server.', 'error');
        return;
      }
      window.open(json.url, '_blank', 'noopener,noreferrer');
    } catch {
      pushToast('Could not initiate Google Drive OAuth.', 'error');
    } finally {
      setWorking(false);
    }
  };

  const handleDisconnectDrive = async () => {
    if (!session?.access_token) {
      updateBackupSettings({ connectedEmail: null });
      return;
    }
    setWorking(true);
    try {
      await fetch('/api/backup/disconnect', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      updateBackupSettings({ connectedEmail: null });
      pushToast('Google Drive backup disconnected and token revoked.', 'info');
    } catch {
      pushToast('Could not revoke server token right now.', 'error');
    } finally {
      setWorking(false);
    }
  };

  const handleCreateEncryptedBackup = async () => {
    if (passphrase.trim().length < 8) {
      pushToast('Enter a recovery passphrase (minimum 8 characters) first.', 'error');
      return;
    }
    setWorking(true);
    try {
      const scope: 'server_synced' | 'device_local' = user ? 'server_synced' : 'device_local';
      const payload = buildSanitizedBackupPayload(data, scope);
      const envelope = await encryptBackupPayload({
        plaintextJson: JSON.stringify(payload),
        passphrase,
        recordCounts: payload.recordCounts,
        backupScope: scope,
      });
      const envelopeText = JSON.stringify(envelope, null, 2);
      const fileName = buildBackupFilename(new Date(), settings.timezone || data.profile.timezone);
      const exportRes = await exportTextFile({
        fileName,
        content: envelopeText,
        mimeType: 'application/octet-stream',
        action: 'save',
      });
      if (!exportRes.ok) {
        if (!exportRes.cancelled) {
          const msg = exportRes.error || 'Backup file could not be saved.';
          updateBackupSettings({ lastBackupStatus: 'failed', lastBackupError: msg });
          pushToast(msg, 'error');
        }
        return;
      }

      const sizeBytes = new Blob([envelopeText]).size;
      const logEntry = {
        id: `bkp-${Date.now()}`,
        backupScope: scope,
        frequencyBucket: 'manual' as const,
        fileName,
        sizeBytes,
        recordCounts: payload.recordCounts,
        checksumSha256: envelope.checksumSha256,
        status: 'verified' as const,
        createdAt: envelope.createdAt,
      };
      appendBackupLog(logEntry);
      updateBackupSettings({
        lastBackupAt: envelope.createdAt,
        lastBackupSizeBytes: sizeBytes,
        lastBackupStatus: 'verified',
        lastBackupError: null,
      });

      const prunable = selectBackupsToPrune([logEntry, ...history], settings);
      pushToast(
        `Encrypted backup verified & downloaded (${fileName}).${prunable.length > 0 ? ` ${prunable.length} older backup(s) eligible for Drive cleanup.` : ''}`,
        'success',
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Backup creation failed.';
      updateBackupSettings({ lastBackupStatus: 'failed', lastBackupError: msg });
      pushToast(msg, 'error');
    } finally {
      setWorking(false);
    }
  };

  const handlePickRestoreFile = async (file: File | undefined) => {
    if (!file) return;
    if (!restorePassphrase.trim()) {
      pushToast('Enter your recovery passphrase before selecting the .pbbackup file.', 'error');
      return;
    }
    setWorking(true);
    try {
      const raw = await file.text();
      const { plaintextJson } = await decryptBackupEnvelope(raw, restorePassphrase);
      const parsed = JSON.parse(plaintextJson) as SanitizedBackupPayload;
      if (!parsed || !parsed.data || !Array.isArray(parsed.data.expenses)) {
        throw new Error('Decrypted backup payload has an invalid schema.');
      }
      setPendingRestore({
        payload: parsed,
        fileName: file.name,
        preview: previewBackupRestore(parsed, data),
      });
    } catch (err) {
      setPendingRestore(null);
      pushToast(err instanceof Error ? err.message : 'Could not decrypt backup file.', 'error');
    } finally {
      setWorking(false);
    }
  };

  const [restoreResultMsg, setRestoreResultMsg] = useState<{
    status: 'verified' | 'needs_review' | 'partial_failure' | 'offline' | 'error';
    text: string;
  } | null>(null);

  const handleExecuteRestore = async (mode: 'merge' | 'replace') => {
    if (!pendingRestore || working) return;
    setWorking(true);
    setRestoreResultMsg(null);
    try {
      if (mode === 'replace') {
        if (user) {
          pushToast(
            'Cloud Replace is disabled for signed-in accounts to prevent accidental cross-device data loss. Use Merge Safely instead.',
            'info',
          );
          return;
        }
        // Guest Mode local replace with automatic pre-restore safety backup copy
        const safetyPayload = buildSanitizedBackupPayload(data, 'device_local');
        const safetyRes = await exportTextFile({
          fileName: `PaisaBachao_PRE_RESTORE_SAFETY_${Date.now()}.json`,
          content: JSON.stringify(safetyPayload, null, 2),
          mimeType: 'application/json',
          action: 'save',
        });
        const prevSnapshot = restoreAppDataSnapshot(pendingRestore.payload.data);
        setPendingRestore(null);
        setRestorePassphrase('');
        pushToast(
          safetyRes.ok
            ? 'Guest data replaced locally from backup. Pre-restore safety copy saved.'
            : 'Guest data replaced locally from backup (safety copy was cancelled or skipped).',
          'success',
          {
            label: 'Rollback',
            onClick: () => {
              restoreAppDataSnapshot(prevSnapshot);
              pushToast('Rolled back to pre-restore state.', 'info');
            },
          },
        );
        return;
      }

      if (user) {
        const res = await restoreCloudMerge(pendingRestore.payload.data);
        setRestoreResultMsg({ status: res.status, text: res.message });
        if (res.status === 'verified') {
          setPendingRestore(null);
          setRestorePassphrase('');
        }
        return;
      }

      // Guest Mode local merge
      const safetyPayload = buildSanitizedBackupPayload(data, 'device_local');
      const safetyRes = await exportTextFile({
        fileName: `PaisaBachao_PRE_RESTORE_SAFETY_${Date.now()}.json`,
        content: JSON.stringify(safetyPayload, null, 2),
        mimeType: 'application/json',
        action: 'save',
      });
      const nextState = mergeBackupIntoState(data, pendingRestore.payload.data);
      const prevSnapshot = restoreAppDataSnapshot(nextState);
      setPendingRestore(null);
      setRestorePassphrase('');
      pushToast(
        safetyRes.ok
          ? 'Backup merged locally (duplicates skipped). Pre-restore safety copy saved.'
          : 'Backup merged locally (duplicates skipped).',
        'success',
        {
          label: 'Rollback',
          onClick: () => {
            restoreAppDataSnapshot(prevSnapshot);
            pushToast('Rolled back to pre-restore state.', 'info');
          },
        },
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Restore failed.';
      setRestoreResultMsg({ status: 'error', text: msg });
      pushToast(msg, 'error');
    } finally {
      setWorking(false);
    }
  };

  return (
    <section id="backup" className="pb-card p-6 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="pb-heading-section flex items-center gap-2">
            <Cloud className="h-5 w-5 text-[#087F5B]" />
            Backup & Restore (Google Drive & Encrypted .pbbackup)
          </h2>
          <p className="mt-1 text-xs text-[var(--pb-text-secondary)]">
            AES-256-GCM encrypted backups with SHA-256 integrity checks. Passwords, OAuth tokens, and API keys are never included.
          </p>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${
            settings.connectedEmail
              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200'
              : 'bg-[var(--pb-surface-muted)] text-[var(--pb-text-secondary)]'
          }`}
        >
          {settings.connectedEmail ? <CheckCircle2 className="h-3.5 w-3.5" /> : <CloudOff className="h-3.5 w-3.5" />}
          {settings.connectedEmail ? `Connected: ${settings.connectedEmail}` : 'Google Drive Not Connected'}
        </span>
      </div>

      {/* Honest Server OAuth Status */}
      {serverConfigured === false ? (
        <div className="flex items-start gap-2.5 rounded-2xl border border-amber-300 bg-amber-50/70 p-3.5 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/35 dark:text-amber-100">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#B45309]" />
          <div>
            <strong>Google Drive Cloud OAuth Not Configured Yet.</strong>{' '}
            {serverMessage} Set <code>GOOGLE_DRIVE_CLIENT_ID</code>, <code>GOOGLE_DRIVE_CLIENT_SECRET</code>, <code>GOOGLE_DRIVE_REDIRECT_URI</code>, and <code>BACKUP_TOKEN_ENCRYPTION_KEY</code> on the server to enable direct automatic Drive uploads to <code>My Drive/PaisaBachao/Backups/</code>.
          </div>
        </div>
      ) : null}

      {/* WhatsApp-style status summary */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="pb-surface-muted p-3">
          <div className="text-[11px] font-bold text-[var(--pb-text-secondary)]">Last Backup</div>
          <div className="mt-0.5 text-xs font-extrabold">
            {settings.lastBackupAt ? new Date(settings.lastBackupAt).toLocaleString('en-IN') : 'Never'}
          </div>
        </div>
        <div className="pb-surface-muted p-3">
          <div className="text-[11px] font-bold text-[var(--pb-text-secondary)]">Latest Size</div>
          <div className="mt-0.5 text-xs font-extrabold">{formatBytes(settings.lastBackupSizeBytes)}</div>
        </div>
        <div className="pb-surface-muted p-3">
          <div className="text-[11px] font-bold text-[var(--pb-text-secondary)]">Next Scheduled</div>
          <div className="mt-0.5 text-xs font-extrabold">
            {nextScheduledIso ? new Date(nextScheduledIso).toLocaleString('en-IN') : 'Manual / Off'}
          </div>
        </div>
        <div className="pb-surface-muted p-3">
          <div className="text-[11px] font-bold text-[var(--pb-text-secondary)]">Backup Scope</div>
          <div className="mt-0.5 text-xs font-extrabold">
            {user ? 'Cloud Synced + Local' : 'Device Local (Guest)'}
          </div>
        </div>
      </div>

      {/* Drive OAuth Connect / Disconnect */}
      <div className="flex flex-wrap items-center gap-2">
        {settings.connectedEmail ? (
          <button
            type="button"
            disabled={working}
            onClick={() => void handleDisconnectDrive()}
            className="pb-btn-secondary text-xs text-rose-600"
          >
            Disconnect Google Drive
          </button>
        ) : (
          <button
            type="button"
            disabled={working || !serverConfigured || !user}
            onClick={() => void handleConnectDrive()}
            className="pb-btn-secondary text-xs"
          >
            <Cloud className="h-4 w-4" />
            {user ? 'Connect Google Drive (drive.file)' : 'Sign in to connect Drive'}
          </button>
        )}
      </div>

      {/* Schedule & Retention Settings */}
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="text-xs font-bold">
          Backup Frequency
          <select
            value={settings.frequency}
            onChange={(e) =>
              updateBackupSettings({
                frequency: e.target.value as BackupSettings['frequency'],
              })
            }
            className="pb-input mt-1 text-sm"
          >
            <option value="off">Off</option>
            <option value="daily">Daily</option>
            <option value="weekly">Weekly</option>
            <option value="monthly">Monthly</option>
            <option value="manual">Manual Only</option>
          </select>
        </label>

        <label className="text-xs font-bold">
          Preferred Time ({settings.timezone || 'Asia/Kolkata'})
          <input
            type="time"
            value={settings.preferredTime}
            onChange={(e) => updateBackupSettings({ preferredTime: e.target.value })}
            className="pb-input mt-1 text-sm"
          />
        </label>

        {settings.frequency === 'weekly' ? (
          <label className="text-xs font-bold">
            Day of Week
            <select
              value={settings.dayOfWeek}
              onChange={(e) => updateBackupSettings({ dayOfWeek: Number(e.target.value) })}
              className="pb-input mt-1 text-sm"
            >
              {['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map(
                (day, idx) => (
                  <option key={day} value={idx}>
                    {day}
                  </option>
                ),
              )}
            </select>
          </label>
        ) : settings.frequency === 'monthly' ? (
          <label className="text-xs font-bold">
            Day of Month (1–31)
            <input
              type="number"
              min={1}
              max={31}
              value={settings.dayOfMonth}
              onChange={(e) =>
                updateBackupSettings({
                  dayOfMonth: Math.min(31, Math.max(1, Number(e.target.value) || 1)),
                })
              }
              className="pb-input mt-1 text-sm"
            />
          </label>
        ) : (
          <label className="flex min-h-[48px] items-center gap-2 self-end text-xs font-semibold">
            <input
              type="checkbox"
              checked={settings.wifiOnly}
              onChange={(e) => updateBackupSettings({ wifiOnly: e.target.checked })}
              className="h-5 w-5 accent-[#087F5B]"
            />
            Wi-Fi only (Android)
          </label>
        )}
      </div>

      {/* Recovery Passphrase Explanation + Create Encrypted Backup */}
      <div className="rounded-2xl border border-[var(--pb-border)] p-4 space-y-3">
        <div className="flex items-start gap-2 text-xs text-[var(--pb-text-secondary)]">
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[#087F5B]" />
          <span>
            <strong>Cross-device Recovery Key:</strong> Your backup is encrypted locally with AES-256-GCM using this passphrase. We never store it — if you forget it, even PaisaBachao cannot decrypt your backup.
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          <input
            type="password"
            placeholder="Recovery passphrase (min 8 chars)"
            value={passphrase}
            onChange={(e) => setPassphrase(e.target.value)}
            className="pb-input flex-1 text-sm"
            autoComplete="new-password"
          />
          <button
            type="button"
            disabled={working || passphrase.trim().length < 8}
            onClick={() => void handleCreateEncryptedBackup()}
            className="pb-btn-primary text-sm"
          >
            {working ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            Backup Now (.pbbackup)
          </button>
        </div>
      </div>

      {/* Encrypted Restore with Preview & Safety Copy */}
      <div className="rounded-2xl border border-[var(--pb-border)] p-4 space-y-3">
        <div className="text-sm font-extrabold flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-[#087F5B]" />
          Restore from Encrypted .pbbackup
        </div>
        <div className="flex flex-wrap gap-2">
          <input
            type="password"
            placeholder="Passphrase used when creating backup"
            value={restorePassphrase}
            onChange={(e) => setRestorePassphrase(e.target.value)}
            className="pb-input flex-1 text-sm"
            autoComplete="off"
          />
          <label className="pb-btn-secondary cursor-pointer text-sm">
            <Upload className="h-4 w-4" /> Select .pbbackup
            <input
              type="file"
              accept=".pbbackup,application/json,application/octet-stream"
              className="hidden"
              onChange={(e) => void handlePickRestoreFile(e.target.files?.[0])}
            />
          </label>
        </div>

        {restoreResultMsg ? (
          <div
            role={restoreResultMsg.status === 'verified' ? 'status' : 'alert'}
            className={`rounded-xl border p-3 text-xs font-medium ${
              restoreResultMsg.status === 'verified'
                ? 'border-emerald-300 bg-emerald-50 text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-100'
                : restoreResultMsg.status === 'needs_review' || restoreResultMsg.status === 'offline'
                  ? 'border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100'
                  : 'border-red-300 bg-red-50 text-red-950 dark:border-red-800 dark:bg-red-950/40 dark:text-red-100'
            }`}
          >
            {restoreResultMsg.text}
          </div>
        ) : null}

        {pendingRestore ? (
          <div className="rounded-xl bg-emerald-50/70 p-3.5 text-xs space-y-2 dark:bg-emerald-950/35">
            <div className="font-extrabold">Preview: {pendingRestore.fileName}</div>
            <div>
              Expenses: {pendingRestore.preview.recordCounts.expenses ?? 0} ({pendingRestore.preview.newExpensesCount} new,{' '}
              {pendingRestore.preview.skippedDuplicateExpenses} duplicates skipped on merge) • Udhar:{' '}
              {pendingRestore.preview.recordCounts.udharEntries ?? 0} • Accounts:{' '}
              {pendingRestore.preview.recordCounts.accounts ?? 0} • Incomes:{' '}
              {pendingRestore.preview.recordCounts.incomes ?? 0}
            </div>
            {user ? (
              <p className="text-[11px] text-[var(--pb-text-secondary)]">
                Merge Safely inserts only missing records into your Supabase account and verifies read-back before showing success. Cloud Replace is disabled for signed-in accounts because atomic full-account wipe/replace across devices is unsafe.
              </p>
            ) : null}
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                disabled={working}
                onClick={() => void handleExecuteRestore('merge')}
                className="pb-btn-primary min-h-[44px] px-4 text-xs"
              >
                {working ? 'Verifying & Restoring…' : 'Merge Safely (Recommended)'}
              </button>
              <button
                type="button"
                disabled={working || Boolean(user)}
                title={
                  user
                    ? 'Disabled for signed-in cloud accounts to prevent unsafe partial wipes. Use Merge Safely.'
                    : 'Replace local Guest Mode data with this backup'
                }
                onClick={() => void handleExecuteRestore('replace')}
                className="inline-flex min-h-[44px] items-center rounded-xl bg-rose-600 px-4 text-xs font-bold text-white disabled:cursor-not-allowed disabled:opacity-45"
              >
                {user ? 'Replace Disabled (Cloud Safety)' : 'Replace Existing Data'}
              </button>
              <button
                type="button"
                disabled={working}
                onClick={() => setPendingRestore(null)}
                className="pb-btn-secondary min-h-[44px] px-3 text-xs"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : null}
      </div>

      {/* Backup History */}
      {history.length > 0 ? (
        <div className="space-y-2">
          <div className="text-xs font-extrabold uppercase tracking-wider text-[var(--pb-text-secondary)] flex items-center gap-1.5">
            <History className="h-3.5 w-3.5" /> Backup History
          </div>
          <ul className="divide-y divide-[var(--pb-border)] text-xs">
            {history.slice(0, 6).map((h) => (
              <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div className="min-w-0">
                  <div className="truncate font-bold">{h.fileName}</div>
                  <div className="text-[var(--pb-text-secondary)]">
                    {new Date(h.createdAt).toLocaleString('en-IN')} • {h.frequencyBucket} •{' '}
                    {formatBytes(h.sizeBytes)}
                  </div>
                </div>
                <span className="rounded-full bg-emerald-100 px-2 py-0.5 font-bold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">
                  {h.status}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
};
