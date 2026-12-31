import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Info,
  Loader2,
  RefreshCw,
  RotateCw,
} from 'lucide-react';
import {
  checkForNativeAppUpdate,
  completeNativeAppUpdate,
  getNativeAppUpdateStatus,
  isNativeAppUpdateBridgeAvailable,
  startNativeFlexibleUpdate,
  subscribeNativeAppUpdateEvents,
  type AppUpdateStatusSnapshot,
} from '@/lib/androidAppUpdates';
import { getAndroidBridgeStatus, isAndroidNotificationBridgeAvailable } from '@/lib/androidBridge';
import { useBranding } from '@/context/BrandingContext';
import { useData } from '@/context/DataContext';
import { t } from '@/lib/i18n';

/**
 * Compact Settings → About → Check for Updates card for the Android APK.
 * Renders null on Web/PWA so Web/PWA behavior remains completely unchanged.
 * Uses only the official Google Play In-App Updates API (flexible flow).
 */
export const AppUpdateAboutCard: React.FC = () => {
  const isAndroidWrapper = isAndroidNotificationBridgeAvailable();
  const bridgeStatus = isAndroidWrapper ? getAndroidBridgeStatus() : null;
  const bridgeAvailable = isAndroidWrapper && isNativeAppUpdateBridgeAvailable();
  const { brand } = useBranding();
  const { data } = useData();
  const lang = data.profile.preferredLanguage;

  const [snapshot, setSnapshot] = useState<AppUpdateStatusSnapshot | null>(null);
  const [actionBusy, setActionBusy] = useState(false);

  const loadStatus = useCallback(async () => {
    if (!bridgeAvailable) return;
    const next = await getNativeAppUpdateStatus();
    if (next) setSnapshot(next);
  }, [bridgeAvailable]);

  useEffect(() => {
    if (!bridgeAvailable) return;
    const unsubscribe = subscribeNativeAppUpdateEvents((eventSnapshot) => {
      setSnapshot(eventSnapshot);
    });
    void loadStatus();
    const onResume = () => {
      void loadStatus();
    };
    window.addEventListener('paisabachao-android-resume', onResume);
    return () => {
      unsubscribe();
      window.removeEventListener('paisabachao-android-resume', onResume);
    };
  }, [bridgeAvailable, loadStatus]);

  // Web / PWA: keep behavior and UI strictly unchanged
  if (!isAndroidWrapper) {
    return null;
  }

  const versionName = snapshot?.versionName || bridgeStatus?.appVersionName || '—';
  const versionCode = snapshot?.versionCode || bridgeStatus?.appVersionCode || 0;
  const state = snapshot?.state ?? 'idle';
  const isSideloaded = snapshot?.installSource === 'sideloaded';
  const isChecking = state === 'checking' || actionBusy;

  const handleCheck = async () => {
    if (!bridgeAvailable || isChecking) return;
    setActionBusy(true);
    setSnapshot((prev) =>
      prev
        ? { ...prev, state: 'checking', message: t(lang, 'checkingForUpdates') }
        : {
            versionName,
            versionCode,
            installSource: 'play_store',
            state: 'checking',
            availableVersionCode: null,
            bytesDownloaded: 0,
            totalBytes: 0,
            downloadPercent: null,
            message: t(lang, 'checkingForUpdates'),
          },
    );
    try {
      const res = await checkForNativeAppUpdate();
      if (res) {
        setSnapshot(res);
      } else {
        setSnapshot((prev) =>
          prev
            ? { ...prev, state: 'error', message: t(lang, 'updateErrorFallback') }
            : null,
        );
      }
    } finally {
      setActionBusy(false);
    }
  };

  const handleStartFlexibleUpdate = async () => {
    if (!bridgeAvailable || isChecking) return;
    setActionBusy(true);
    try {
      const res = await startNativeFlexibleUpdate();
      if (res) {
        setSnapshot(res);
      } else {
        setSnapshot((prev) =>
          prev
            ? { ...prev, state: 'error', message: t(lang, 'updateErrorFallback') }
            : null,
        );
      }
    } finally {
      setActionBusy(false);
    }
  };

  const handleCompleteUpdate = async () => {
    if (!bridgeAvailable || isChecking) return;
    setActionBusy(true);
    try {
      const res = await completeNativeAppUpdate();
      if (res) setSnapshot(res);
    } finally {
      setActionBusy(false);
    }
  };

  const pct = snapshot?.downloadPercent ?? null;

  return (
    <section
      className="pb-card p-3.5 sm:p-5 space-y-3"
      aria-labelledby="settings-about-heading"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2
          id="settings-about-heading"
          className="pb-heading-section flex items-center gap-2"
        >
          <Info className="h-5 w-5 text-[var(--pb-primary-text)]" aria-hidden="true" />
          <span>{t(lang, 'aboutSectionTitle')}</span>
        </h2>
        {snapshot ? (
          <span className="rounded-full border border-[var(--pb-border)] bg-[var(--pb-surface-muted)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--pb-text-secondary)]">
            {snapshot.installSource === 'play_store' ? 'Google Play' : 'QA Sideloaded Build'}
          </span>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--pb-border)] bg-[var(--pb-surface-muted)] px-3.5 py-2.5">
        <div className="min-w-0">
          <div className="text-xs font-semibold text-[var(--pb-text-secondary)]">
            {brand.displayName} • {t(lang, 'installedVersionLabel')}
          </div>
          <div className="text-sm font-extrabold tabular-nums">
            v{versionName}
            {versionCode > 0 ? ` (Build ${versionCode})` : ''}
          </div>
        </div>

        {bridgeAvailable &&
        (state === 'idle' || state === 'up_to_date' || state === 'unavailable_sideloaded') ? (
          <button
            type="button"
            disabled={isChecking}
            onClick={() => void handleCheck()}
            className="pb-btn-secondary min-h-[40px] shrink-0 whitespace-nowrap px-3 text-xs"
          >
            {isChecking ? (
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5 shrink-0" />
            )}
            <span>{t(lang, 'checkForUpdatesBtn')}</span>
          </button>
        ) : null}
      </div>

      {!bridgeAvailable ? (
        <div
          role="status"
          className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-100"
        >
          In-app updates require an updated Android System WebView.
        </div>
      ) : null}

      {state === 'checking' ? (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl border border-[var(--pb-border)] bg-[var(--pb-surface)] p-3 text-xs font-semibold text-[var(--pb-text-secondary)]"
        >
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[var(--pb-primary-text)]" />
          <span>{t(lang, 'checkingForUpdates')}</span>
        </div>
      ) : null}

      {state === 'up_to_date' ? (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-[#E8F8F0] p-3 text-xs font-semibold text-[#065F46] dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{t(lang, 'alreadyUpToDate')}</span>
        </div>
      ) : null}

      {state === 'available' ? (
        <div className="space-y-2.5 rounded-xl border border-[var(--pb-primary)]/30 bg-[var(--pb-primary-light)] p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-0.5">
              <div className="text-xs font-extrabold text-[var(--pb-primary-text)]">
                {t(lang, 'updateAvailableLabel')}
                {snapshot?.availableVersionCode ? ` (Build ${snapshot.availableVersionCode})` : ''}
              </div>
              <p className="text-[11px] text-[var(--pb-text-secondary)]">
                {t(lang, 'updateBackgroundNote')}
              </p>
            </div>
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => void handleStartFlexibleUpdate()}
              className="pb-btn-primary min-h-[40px] shrink-0 whitespace-nowrap px-3.5 text-xs"
            >
              <Download className="h-3.5 w-3.5 shrink-0" />
              <span>{t(lang, 'updateNowBtn')}</span>
            </button>
          </div>
        </div>
      ) : null}

      {state === 'downloading' ? (
        <div
          role="status"
          className="space-y-2 rounded-xl border border-[var(--pb-border)] bg-[var(--pb-surface)] p-3"
        >
          <div className="flex items-center justify-between gap-2 text-xs font-bold">
            <span className="flex items-center gap-2">
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--pb-primary-text)]" />
              <span>{t(lang, 'downloadingUpdate')}</span>
            </span>
            {pct !== null ? <span className="tabular-nums">{pct}%</span> : null}
          </div>
          <div
            role="progressbar"
            aria-label={t(lang, 'downloadingUpdate')}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={pct ?? undefined}
            className="h-2 w-full overflow-hidden rounded-full bg-[var(--pb-surface-muted)]"
          >
            <div
              className={`h-full rounded-full bg-[var(--pb-primary)] transition-all duration-300 ${
                pct === null ? 'w-1/3 animate-pulse' : ''
              }`}
              style={pct !== null ? { width: `${pct}%` } : undefined}
            />
          </div>
          <p className="text-[11px] text-[var(--pb-text-secondary)]">
            {t(lang, 'updateBackgroundNote')}
          </p>
        </div>
      ) : null}

      {state === 'downloaded' ? (
        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-emerald-300 bg-[#E8F8F0] p-3 dark:border-emerald-800 dark:bg-emerald-950/50">
          <div className="space-y-0.5 text-xs text-[#065F46] dark:text-emerald-200">
            <div className="flex items-center gap-1.5 font-extrabold">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{t(lang, 'updateReadyToInstall')}</span>
            </div>
            <p className="text-[11px] opacity-90">
              {snapshot?.message ||
                'Save any open entry, then tap Restart to update. Your data and login stay safe.'}
            </p>
          </div>
          <button
            type="button"
            disabled={actionBusy}
            onClick={() => void handleCompleteUpdate()}
            className="pb-btn-primary min-h-[40px] shrink-0 whitespace-nowrap px-3.5 text-xs"
          >
            <RotateCw className="h-3.5 w-3.5 shrink-0" />
            <span>{t(lang, 'restartToUpdateBtn')}</span>
          </button>
        </div>
      ) : null}

      {state === 'installing' ? (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl border border-[var(--pb-border)] bg-[var(--pb-surface)] p-3 text-xs font-semibold"
        >
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[var(--pb-primary-text)]" />
          <span>{snapshot?.message || 'Installing update...'}</span>
        </div>
      ) : null}

      {state === 'cancelled' ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-100"
        >
          <span>{t(lang, 'updateCancelledNote')}</span>
          <div className="flex items-center gap-1.5">
            {snapshot?.availableVersionCode ? (
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => void handleStartFlexibleUpdate()}
                className="pb-btn-primary min-h-[36px] shrink-0 whitespace-nowrap px-3 text-xs"
              >
                {t(lang, 'updateNowBtn')}
              </button>
            ) : null}
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => void handleCheck()}
              className="pb-btn-secondary min-h-[36px] shrink-0 whitespace-nowrap px-3 text-xs"
            >
              {t(lang, 'retry')}
            </button>
          </div>
        </div>
      ) : null}

      {state === 'unavailable_sideloaded' || (isSideloaded && state === 'idle') ? (
        <div
          role="status"
          className="space-y-1.5 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-100"
        >
          <p className="font-semibold">{t(lang, 'sideloadedUpdateUnavailable')}</p>
          <code className="block overflow-x-auto rounded-lg bg-amber-100/80 px-2.5 py-1.5 font-mono text-[11px] dark:bg-amber-900/50">
            adb install -r app-release.apk
          </code>
        </div>
      ) : null}

      {state === 'error' ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-[#C2413B] dark:border-red-800 dark:bg-red-950"
        >
          <span className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{snapshot?.message || t(lang, 'updateErrorFallback')}</span>
          </span>
          <button
            type="button"
            disabled={actionBusy}
            onClick={() => void handleCheck()}
            className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-red-300 bg-white px-3 text-xs font-bold text-[#C2413B] hover:bg-red-100 dark:border-red-700 dark:bg-red-950/60"
          >
            <RotateCw className="h-3.5 w-3.5 shrink-0" />
            <span>{t(lang, 'retry')}</span>
          </button>
        </div>
      ) : null}
    </section>
  );
};
