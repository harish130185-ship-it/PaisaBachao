import React, { useCallback, useEffect, useState } from 'react';
import { Bell, BellOff, BellRing, CheckCircle2, ExternalLink, Send } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useData } from '@/context/DataContext';
import {
  getDeviceNotificationStatus,
  isDeviceAlertsEnabled,
  openDeviceNotificationSettings,
  requestDeviceNotificationPermission,
  sendTestDeviceNotification,
  syncDeviceNotifications,
  type DeviceNotificationStatus,
} from '@/lib/deviceNotifications';

export const DeviceNotificationsSettingsCard: React.FC = () => {
  const { user } = useAuth();
  const { data, updateProfile, pushToast } = useData();
  const scopeId = user?.id ?? 'guest';

  const [status, setStatus] = useState<DeviceNotificationStatus>(() => getDeviceNotificationStatus());
  const [busy, setBusy] = useState(false);

  const refreshStatus = useCallback(() => {
    setStatus(getDeviceNotificationStatus());
  }, []);

  useEffect(() => {
    refreshStatus();
    const onRefresh = () => refreshStatus();
    window.addEventListener('focus', onRefresh);
    window.addEventListener('paisabachao-android-resume', onRefresh);
    window.addEventListener('paisabachao-android-notif-permission', onRefresh);
    document.addEventListener('visibilitychange', onRefresh);
    return () => {
      window.removeEventListener('focus', onRefresh);
      window.removeEventListener('paisabachao-android-resume', onRefresh);
      window.removeEventListener('paisabachao-android-notif-permission', onRefresh);
      document.removeEventListener('visibilitychange', onRefresh);
    };
  }, [refreshStatus]);

  const alertsEnabled = isDeviceAlertsEnabled(data.profile.notifications, status.platform);
  const isReady = status.supported && status.permission === 'granted' && status.systemEnabled && alertsEnabled;
  const isBlocked =
    status.supported &&
    ((status.permission === 'granted' && !status.systemEnabled) || status.permission === 'denied');

  const handleEnable = async () => {
    setBusy(true);
    try {
      const next = await requestDeviceNotificationPermission();
      setStatus(next);
      const allowed = next.permission === 'granted' && next.systemEnabled;
      // Only update synced profile flag when this device actually grants OS permission,
      // so denying/blocking OS permission on one phone does not pause alerts on another device.
      if (allowed) {
        await updateProfile({
          notifications: {
            ...data.profile.notifications,
            pushPermissionAsked: true,
            pushEnabled: true,
          },
        });
        const nextData = {
          ...data,
          profile: {
            ...data.profile,
            notifications: {
              ...data.profile.notifications,
              pushPermissionAsked: true,
              pushEnabled: true,
            },
          },
        };
        await syncDeviceNotifications({ scopeId, data: nextData, currency: data.profile.currency });
        pushToast(
          next.platform === 'android'
            ? 'Mobile notifications enabled for bills, budgets & alerts.'
            : 'Browser notifications enabled when the web app is open.',
          'success',
        );
      } else if (next.platform === 'android' && !next.systemEnabled) {
        pushToast('Please allow notifications for PaisaBachao in Android Settings.', 'info');
      } else {
        pushToast('Permission not granted on this device. In-app bell reminders remain active.', 'info');
      }
    } finally {
      setBusy(false);
    }
  };

  const handlePause = async () => {
    setBusy(true);
    try {
      await updateProfile({
        notifications: {
          ...data.profile.notifications,
          pushPermissionAsked: true,
          pushEnabled: false,
        },
      });
      await syncDeviceNotifications({
        scopeId,
        data: {
          ...data,
          profile: {
            ...data.profile,
            notifications: {
              ...data.profile.notifications,
              pushPermissionAsked: true,
              pushEnabled: false,
            },
          },
        },
        currency: data.profile.currency,
      });
      pushToast('Mobile notifications paused. In-app bell alerts remain active.', 'info');
    } finally {
      setBusy(false);
    }
  };

  const handleTest = async () => {
    setBusy(true);
    try {
      const ok = await sendTestDeviceNotification({
        scopeId,
        hideAmounts: Boolean(data.profile.hideAmounts),
      });
      if (ok) {
        pushToast('Test notification sent to your device tray.', 'success');
      } else {
        pushToast('Could not send test notification. Check notification permission.', 'error');
      }
    } finally {
      setBusy(false);
    }
  };

  if (!status.supported) {
    return (
      <section className="pb-card p-3.5 sm:p-5 space-y-2">
        <div className="flex items-center gap-2.5">
          <BellOff className="h-5 w-5 text-[var(--pb-text-secondary)]" aria-hidden="true" />
          <h2 className="pb-heading-section">Mobile &amp; Browser Notifications</h2>
        </div>
        <p className="text-xs text-[var(--pb-text-secondary)]">
          This browser does not expose system notifications. In-app bell reminders remain active inside PaisaBachao.
        </p>
      </section>
    );
  }

  return (
    <section className="pb-card p-3.5 sm:p-5 space-y-4" aria-labelledby="device-notifs-heading">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
              isReady
                ? 'bg-[#E8F8F0] text-[#087F5B] dark:bg-emerald-950/60 dark:text-emerald-300'
                : 'bg-[var(--pb-surface-muted)] text-[var(--pb-text-secondary)]'
            }`}
          >
            {isReady ? <BellRing className="h-5 w-5" /> : <Bell className="h-5 w-5" />}
          </span>
          <div>
            <h2 id="device-notifs-heading" className="pb-heading-section">
              Mobile &amp; Browser Notifications
            </h2>
            <p className="mt-0.5 text-xs text-[var(--pb-text-secondary)]">
              {status.platform === 'android'
                ? 'Shows bill due reminders, budget limit alerts, wishlist target price alerts, and optional payment drafts in your Android notification tray — including bill reminders when the app is closed.'
                : 'Shows the same bill due, budget limit, and wishlist target price alerts in your phone/desktop notification tray while the web app is open.'}
            </p>
          </div>
        </div>

        <span
          className={`rounded-lg px-2.5 py-1 text-xs font-bold ${
            isReady
              ? 'bg-[#E8F8F0] text-[#065F46] dark:bg-emerald-950/70 dark:text-emerald-200'
              : isBlocked
                ? 'bg-amber-100 text-[#B45309] dark:bg-amber-950/60 dark:text-amber-200'
                : 'bg-[var(--pb-surface-muted)] text-[var(--pb-text-secondary)]'
          }`}
        >
          {isReady
            ? 'Active'
            : isBlocked
              ? 'Blocked in Settings'
              : alertsEnabled && status.permission !== 'granted'
                ? 'Permission Needed'
                : 'Paused'}
        </span>
      </div>

      {status.platform === 'web' ? (
        <p className="rounded-xl border border-[var(--pb-border)] bg-[var(--pb-surface-muted)] p-3 text-xs text-[var(--pb-text-secondary)]">
          Web note: Browser alerts appear while PaisaBachao is open (or running in a tab/PWA). For closed-app reminders without a push server, use the Android app.
        </p>
      ) : (
        <p className="rounded-xl border border-[var(--pb-border)] bg-[var(--pb-surface-muted)] p-3 text-xs text-[var(--pb-text-secondary)]">
          All alerts stay on your device (no Firebase or extra SMS/location permissions). Lock-screen previews are hidden by default (private visibility with generic text), and amounts are omitted inside the notification shade when &ldquo;Hide financial amounts&rdquo; is enabled above. OS notification permission is checked per device.
        </p>
      )}

      <div className="flex flex-wrap gap-2.5">
        {!isReady ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleEnable()}
            className="pb-btn-primary text-xs sm:text-sm"
          >
            <CheckCircle2 className="h-4 w-4" />
            {status.permission === 'granted' && status.systemEnabled
              ? 'Resume Mobile Notifications'
              : 'Enable Mobile Notifications'}
          </button>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={() => void handlePause()}
            className="pb-btn-secondary text-xs sm:text-sm"
          >
            <BellOff className="h-4 w-4" />
            Pause Mobile Notifications
          </button>
        )}

        {isReady ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleTest()}
            className="pb-btn-secondary text-xs sm:text-sm"
          >
            <Send className="h-4 w-4" />
            Send Test Notification
          </button>
        ) : null}

        {status.platform === 'android' ? (
          <button
            type="button"
            onClick={() => {
              openDeviceNotificationSettings();
              refreshStatus();
            }}
            className="pb-btn-secondary text-xs sm:text-sm"
          >
            <ExternalLink className="h-4 w-4" />
            Open Phone Notification Settings
          </button>
        ) : null}
      </div>
    </section>
  );
};
