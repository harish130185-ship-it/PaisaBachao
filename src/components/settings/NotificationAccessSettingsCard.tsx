import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BellOff, CheckCircle2, ExternalLink, ShieldAlert, ShieldCheck, Smartphone, Trash2 } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useData } from '@/context/DataContext';
import {
  clearAndroidPendingSuggestions,
  getAndroidBridgeStatus,
  isAndroidNotificationBridgeAvailable,
  openAndroidNotificationAccessSettings,
  setAndroidActiveProfileScope,
  setAndroidDisclosureConsented,
  setAndroidListenerEnabled,
  setAndroidSelectedSources,
  type AndroidBridgeStatus,
} from '@/lib/androidBridge';
import { SUPPORTED_PAYMENT_SOURCES } from '@/lib/paymentNotificationParser';
import { clearReviewDataForScope, loadReviewDrafts } from '@/lib/reviewTransactionsStore';

export const NotificationAccessSettingsCard: React.FC = () => {
  const { user } = useAuth();
  const { pushToast } = useData();
  const scopeId = user?.id ?? 'guest';

  const bridgeAvailable = isAndroidNotificationBridgeAvailable();
  const [status, setStatus] = useState<AndroidBridgeStatus | null>(() =>
    bridgeAvailable ? getAndroidBridgeStatus() : null,
  );
  const [selectedSources, setSelectedSources] = useState<string[]>(
    () => status?.selectedSourceIds ?? [],
  );
  const [disclosureOpen, setDisclosureOpen] = useState(false);
  const [pendingCount, setPendingCount] = useState<number>(
    () => loadReviewDrafts(scopeId).length + (status?.pendingCount ?? 0),
  );

  const refreshStatus = useCallback(() => {
    if (!bridgeAvailable) return;
    setAndroidActiveProfileScope(scopeId);
    const next = getAndroidBridgeStatus();
    setStatus(next);
    if (next) {
      setSelectedSources(next.selectedSourceIds);
      setPendingCount(loadReviewDrafts(scopeId).length + next.pendingCount);
    }
  }, [bridgeAvailable, scopeId]);

  useEffect(() => {
    refreshStatus();
    if (!bridgeAvailable) return;
    const onFocus = () => refreshStatus();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') refreshStatus();
    };
    window.addEventListener('focus', onFocus);
    window.addEventListener('paisabachao-android-resume', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('paisabachao-android-resume', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [bridgeAvailable, refreshStatus]);

  const handleToggleSource = (sourceId: string) => {
    const next = selectedSources.includes(sourceId)
      ? selectedSources.filter((id) => id !== sourceId)
      : [...selectedSources, sourceId];
    setSelectedSources(next);
    setAndroidSelectedSources(next);
    refreshStatus();
  };

  const handleAgreeDisclosureAndOpenSettings = () => {
    // Affirmative user consent recorded ONLY on explicit button tap
    setDisclosureOpen(false);
    setAndroidActiveProfileScope(scopeId);
    setAndroidDisclosureConsented(true);
    setAndroidSelectedSources(selectedSources);
    setAndroidListenerEnabled(true);
    const opened = openAndroidNotificationAccessSettings();
    if (!opened) {
      pushToast('Could not open Android Notification Access settings.', 'error');
    } else {
      pushToast(
        'Enable PaisaBachao on the Android Notification Access screen, then return here.',
        'info',
      );
    }
    refreshStatus();
  };

  const handleTurnOff = () => {
    setAndroidListenerEnabled(false);
    refreshStatus();
    pushToast('Payment notification detection paused. No new alerts will be read.', 'info');
  };

  const handleClearPending = () => {
    clearReviewDataForScope(scopeId);
    if (bridgeAvailable) {
      clearAndroidPendingSuggestions();
    }
    refreshStatus();
    setPendingCount(0);
    pushToast('Pending transaction suggestions cleared from this device.', 'info');
  };

  if (!bridgeAvailable) {
    return (
      <div className="pb-card p-6 space-y-3">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--pb-surface-muted)] text-[var(--pb-text-secondary)]">
            <Smartphone className="h-5 w-5" />
          </span>
          <div className="space-y-1">
            <h2 className="pb-heading-section">Payment Notification Detection (Android App Only)</h2>
            <p className="text-sm text-[var(--pb-text-secondary)]">
              Automatic payment alert detection uses Android&apos;s <code className="text-xs">NotificationListenerService</code> and is <strong>not available in a web browser or PWA</strong>. Your browser cannot access payment notifications, and no fake access is shown here.
            </p>
            <p className="text-xs text-[var(--pb-text-secondary)]">
              To review optional payment suggestions on Android, install the PaisaBachao Android app and opt in from Settings after reading the privacy disclosure.{' '}
              <Link to="/privacy" className="font-semibold text-[#087F5B] hover:underline">
                Privacy Policy
              </Link>
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 pt-1">
          <Link to="/app/expenses?tab=review" className="pb-btn-secondary min-h-[44px] text-xs">
            Open Review Transactions
          </Link>
        </div>
      </div>
    );
  }

  const isGranted = Boolean(status?.notificationAccessGranted);
  const isEnabled = Boolean(status?.listenerEnabled && status?.disclosureConsented);
  const isActive = isGranted && isEnabled && selectedSources.length > 0;
  const isRevoked = Boolean(isEnabled && !isGranted);

  return (
    <div className="pb-card p-6 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
              isActive
                ? 'bg-[#E8F8F0] text-[#087F5B] dark:bg-emerald-950/60 dark:text-emerald-300'
                : 'bg-[var(--pb-surface-muted)] text-[var(--pb-text-secondary)]'
            }`}
          >
            {isActive ? <ShieldCheck className="h-5 w-5" /> : <BellOff className="h-5 w-5" />}
          </span>
          <div>
            <h2 className="pb-heading-section">Payment Notification Access (Android)</h2>
            <p className="mt-0.5 text-xs text-[var(--pb-text-secondary)]">
              Off by default. Parses only clear outgoing payment alerts from selected apps on your device into{' '}
              <Link to="/app/expenses?tab=review" className="font-semibold text-[#087F5B] hover:underline">
                Review Transactions
              </Link>
              . OTPs, chats, and raw text are never stored, logged, or uploaded.
            </p>
          </div>
        </div>

        <span
          className={`rounded-lg px-2.5 py-1 text-xs font-bold ${
            isActive
              ? 'bg-[#E8F8F0] text-[#065F46] dark:bg-emerald-950/70 dark:text-emerald-200'
              : isRevoked
                ? 'bg-amber-100 text-[#B45309] dark:bg-amber-950/60 dark:text-amber-200'
                : 'bg-[var(--pb-surface-muted)] text-[var(--pb-text-secondary)]'
          }`}
        >
          {isActive
            ? 'Active (Selected Apps)'
            : isRevoked
              ? 'Access Off / Revoked'
              : isEnabled
                ? 'Select Apps Below'
                : 'Off (Default)'}
        </span>
      </div>

      {isRevoked ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-100"
        >
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#B45309]" />
          <span>
            Android Notification Access is currently turned off or revoked. No payment alerts are being read. Review the disclosure and tap Enable to grant access again.
          </span>
        </div>
      ) : null}

      {/* Supported payment & bank app allowlist */}
      <div className="space-y-2.5">
        <div className="text-xs font-bold uppercase tracking-wide text-[var(--pb-text-secondary)]">
          Supported Payment & Bank Apps (Select Only What You Want)
        </div>
        <p className="text-xs text-[var(--pb-text-secondary)]">
          OTP/SMS apps, WhatsApp, Telegram, email, and all unselected apps are strictly ignored.
        </p>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {SUPPORTED_PAYMENT_SOURCES.map((src) => {
            const checked = selectedSources.includes(src.id);
            return (
              <label
                key={src.id}
                className={`flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2 text-sm font-semibold transition-colors ${
                  checked
                    ? 'border-[#087F5B] bg-[#E8F8F0] text-[#065F46] dark:bg-emerald-950/50 dark:text-emerald-200'
                    : 'border-[var(--pb-border)] bg-[var(--pb-surface)]'
                }`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => handleToggleSource(src.id)}
                  className="h-4 w-4 accent-[#087F5B]"
                />
                <span className="truncate">{src.label}</span>
              </label>
            );
          })}
        </div>
      </div>

      {/* Actions */}
      <div className="flex flex-wrap gap-2.5 border-t border-[var(--pb-border)] pt-4">
        {!isActive ? (
          <button
            type="button"
            onClick={() => setDisclosureOpen(true)}
            className="pb-btn-primary text-xs sm:text-sm"
          >
            <CheckCircle2 className="h-4 w-4" />
            {isRevoked ? 'Review Disclosure & Re-enable Access' : 'Review Disclosure & Enable'}
          </button>
        ) : (
          <button
            type="button"
            onClick={handleTurnOff}
            className="pb-btn-secondary text-xs sm:text-sm"
          >
            <BellOff className="h-4 w-4" />
            Turn Off Detection
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            openAndroidNotificationAccessSettings();
            refreshStatus();
          }}
          className="pb-btn-secondary text-xs sm:text-sm"
        >
          <ExternalLink className="h-4 w-4" />
          Open / Revoke Android Access
        </button>

        <button
          type="button"
          onClick={handleClearPending}
          className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-red-200 px-4 py-2 text-xs sm:text-sm font-bold text-[#C2413B] hover:bg-red-50 dark:border-red-900 dark:hover:bg-red-950/40"
        >
          <Trash2 className="h-4 w-4" />
          Clear Pending Suggestions{pendingCount > 0 ? ` (${pendingCount})` : ''}
        </button>
      </div>

      {/* Prominent In-App Disclosure Dialog (Google Play User Data Policy 10144311) */}
      {disclosureOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="nls-disclosure-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4"
        >
          <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-3xl border border-[var(--pb-border)] bg-[var(--pb-surface)] p-6 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#E8F8F0] text-[#087F5B] dark:bg-emerald-950 dark:text-emerald-300">
                <ShieldCheck className="h-6 w-6" />
              </span>
              <div>
                <h3 id="nls-disclosure-title" className="text-lg font-extrabold">
                  Prominent Disclosure: Notification Access
                </h3>
                <p className="text-xs text-[var(--pb-text-secondary)]">
                  Please read before turning on Android Notification Access.
                </p>
              </div>
            </div>

            <div className="space-y-2.5 text-sm leading-relaxed text-[var(--pb-text-primary)]">
              <p>
                <strong>What PaisaBachao accesses:</strong> When you enable this optional feature, PaisaBachao uses Android&apos;s Notification Listener Service to inspect incoming notifications <strong>only from the payment and bank apps you select</strong>, including while the app is closed.
              </p>
              <p>
                <strong>How data is used:</strong> Notifications are parsed strictly <strong>on your device</strong> to detect clear, successful outgoing payments and create local pending expense suggestions inside <strong>Expenses → Review Transactions</strong>. Nothing is added to your budget, reports, or Supabase cloud account until you explicitly tap <strong>Approve</strong>.
              </p>
              <p>
                <strong>What is ignored and never stored:</strong> OTPs, verification codes, SMS/chat apps (such as WhatsApp or Messages), incoming credits, refunds, failed/pending alerts, and payment requests are ignored. Raw notification text, OTPs, account/card numbers, and full UPI IDs are <strong>never stored, logged, or uploaded</strong>. Only a one-way SHA-256 hash of a verified payment reference (such as a UTR) may be kept locally to merge duplicate UPI + bank alerts.
              </p>
              <p>
                <strong>Your control:</strong> This feature is <strong>OFF by default</strong>. You can turn it off, change selected apps, clear pending suggestions, or revoke Android Notification Access in system settings at any time. Read our{' '}
                <Link
                  to="/privacy"
                  onClick={() => setDisclosureOpen(false)}
                  className="font-bold text-[#087F5B] hover:underline"
                >
                  Privacy Policy
                </Link>
                .
              </p>
            </div>

            {selectedSources.length === 0 ? (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs font-semibold text-amber-950 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-100">
                Tip: After granting access, tick at least one payment or bank app in the list above so PaisaBachao knows which alerts to process.
              </div>
            ) : null}

            <div className="flex flex-wrap justify-end gap-2.5 border-t border-[var(--pb-border)] pt-4">
              <button
                type="button"
                onClick={() => setDisclosureOpen(false)}
                className="pb-btn-secondary text-sm"
              >
                Not Now
              </button>
              <button
                type="button"
                onClick={handleAgreeDisclosureAndOpenSettings}
                className="pb-btn-primary text-sm"
              >
                I Agree & Open Android Settings
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
};
