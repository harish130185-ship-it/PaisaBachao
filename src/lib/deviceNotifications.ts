import type { AppDataState, CurrencyCode, NotificationPrefs } from '@/types/domain';
import {
  buildScheduledBillPayloads,
  computeInAppAlerts,
  isSafeAppRoute,
  type AppAlert,
} from './alerts';
import {
  clearAndroidDeviceNotificationsForScope,
  getAndroidNotificationStatus,
  isAndroidLocalNotificationBridgeAvailable,
  openAndroidAppNotificationSettings,
  requestAndroidNotificationPermission,
  setAndroidDeviceNotificationsConfig,
  showAndroidLocalNotification,
  syncAndroidScheduledBillReminders,
} from './androidBridge';

export type DeviceNotificationPlatform = 'android' | 'web' | 'unsupported';

export interface DeviceNotificationStatus {
  platform: DeviceNotificationPlatform;
  supported: boolean;
  permission: 'granted' | 'denied' | 'default' | 'unsupported';
  systemEnabled: boolean;
}

const DELIVERED_KEY_PREFIX = 'paisabachao-notified-keys:';
const MAX_DELIVERED_KEYS = 200;

export function isDeviceAlertsEnabled(
  prefs: NotificationPrefs | undefined,
  platform: DeviceNotificationPlatform,
): boolean {
  if (prefs?.pushPermissionAsked) {
    return Boolean(prefs.pushEnabled);
  }
  return platform === 'android';
}

export function getDeviceNotificationStatus(): DeviceNotificationStatus {
  if (typeof window === 'undefined') {
    return {
      platform: 'unsupported',
      supported: false,
      permission: 'unsupported',
      systemEnabled: false,
    };
  }

  if (isAndroidLocalNotificationBridgeAvailable()) {
    const native = getAndroidNotificationStatus();
    if (!native) {
      return {
        platform: 'android',
        supported: true,
        permission: 'default',
        systemEnabled: true,
      };
    }
    return {
      platform: 'android',
      supported: native.supported,
      permission: native.permissionGranted ? 'granted' : 'default',
      systemEnabled: native.systemNotificationsEnabled,
    };
  }

  if ('Notification' in window && typeof window.Notification === 'function') {
    const perm = window.Notification.permission;
    return {
      platform: 'web',
      supported: true,
      permission: perm === 'granted' || perm === 'denied' ? perm : 'default',
      systemEnabled: perm !== 'denied',
    };
  }

  return {
    platform: 'unsupported',
    supported: false,
    permission: 'unsupported',
    systemEnabled: false,
  };
}

export function openDeviceNotificationSettings(): boolean {
  if (isAndroidLocalNotificationBridgeAvailable()) {
    return openAndroidAppNotificationSettings();
  }
  return false;
}

export async function requestDeviceNotificationPermission(): Promise<DeviceNotificationStatus> {
  if (typeof window === 'undefined') {
    return getDeviceNotificationStatus();
  }

  if (isAndroidLocalNotificationBridgeAvailable()) {
    return new Promise<DeviceNotificationStatus>((resolve) => {
      let settled = false;
      const finish = (status: DeviceNotificationStatus) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        window.removeEventListener('paisabachao-android-notif-permission', onResult);
        resolve(status);
      };

      const onResult = (ev: Event) => {
        const detail = (ev as CustomEvent<{ granted?: boolean; systemNotificationsEnabled?: boolean }>)
          .detail;
        const granted = Boolean(detail?.granted);
        const systemEnabled = detail?.systemNotificationsEnabled !== false;
        finish({
          platform: 'android',
          supported: true,
          permission: granted ? 'granted' : 'denied',
          systemEnabled,
        });
      };

      const timer = window.setTimeout(() => {
        finish(getDeviceNotificationStatus());
      }, 12_000);

      window.addEventListener('paisabachao-android-notif-permission', onResult);
      const launched = requestAndroidNotificationPermission();
      if (!launched) {
        finish(getDeviceNotificationStatus());
      }
    });
  }

  if ('Notification' in window && typeof window.Notification === 'function') {
    try {
      const res = await window.Notification.requestPermission();
      return {
        platform: 'web',
        supported: true,
        permission: res === 'granted' || res === 'denied' ? res : 'default',
        systemEnabled: res !== 'denied',
      };
    } catch {
      return getDeviceNotificationStatus();
    }
  }

  return getDeviceNotificationStatus();
}

function getDeliveredStorageKey(scopeId: string): string {
  return `${DELIVERED_KEY_PREFIX}${scopeId}`;
}

export function loadDeliveredAlertKeys(scopeId: string, storage?: Storage): Set<string> {
  const clean = (scopeId || '').trim();
  if (!clean) return new Set();
  const target = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
  if (!target) return new Set();
  try {
    const raw = target.getItem(getDeliveredStorageKey(clean));
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((k): k is string => typeof k === 'string' && k.length > 0));
  } catch {
    return new Set();
  }
}

function saveDeliveredAlertKey(scopeId: string, key: string, storage?: Storage): void {
  const clean = (scopeId || '').trim();
  if (!clean || !key) return;
  const target = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
  if (!target) return;
  try {
    const current = Array.from(loadDeliveredAlertKeys(clean, target)).filter((k) => k !== key);
    current.push(key);
    const trimmed =
      current.length > MAX_DELIVERED_KEYS ? current.slice(current.length - MAX_DELIVERED_KEYS) : current;
    target.setItem(getDeliveredStorageKey(clean), JSON.stringify(trimmed));
  } catch {
    // ignore storage quota errors
  }
}

export function clearDeviceNotificationState(scopeId: string, storage?: Storage): void {
  const clean = (scopeId || '').trim();
  const target = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
  if (target && clean) {
    try {
      target.removeItem(getDeliveredStorageKey(clean));
    } catch {
      // ignore
    }
  }
  if (isAndroidLocalNotificationBridgeAvailable()) {
    clearAndroidDeviceNotificationsForScope(clean);
  }
}

async function showWebSystemNotification(params: {
  title: string;
  body: string;
  tag: string;
  route: string;
}): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (window.Notification.permission !== 'granted') return false;
  const safeRoute = isSafeAppRoute(params.route);

  try {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator && navigator.serviceWorker?.getRegistration) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(params.title, {
          body: params.body,
          tag: params.tag,
          icon: '/icon.svg',
          badge: '/icon.svg',
          data: { url: safeRoute },
        });
        return true;
      }
    }
  } catch {
    // fallback to Notification constructor below
  }

  try {
    const notif = new window.Notification(params.title, {
      body: params.body,
      tag: params.tag,
      icon: '/icon.svg',
    });
    notif.onclick = () => {
      try {
        window.focus();
        if (window.location.pathname + window.location.search !== safeRoute) {
          window.location.assign(safeRoute);
        }
      } catch {
        // ignore navigation errors
      }
      notif.close();
    };
    return true;
  } catch {
    return false;
  }
}

function channelKeyForAlert(alert: AppAlert): 'bill' | 'alert' {
  return alert.kind === 'bill' ? 'bill' : 'alert';
}

export interface SyncDeviceNotificationsResult {
  platform: DeviceNotificationPlatform;
  dispatchedCount: number;
  scheduledBillsCount: number;
}

/**
 * Syncs in-app alerts to mobile/system notifications (Android native + Web/PWA)
 * and updates Android's background bill reminder schedule.
 */
export async function syncDeviceNotifications(params: {
  scopeId: string;
  data: AppDataState;
  currency?: CurrencyCode;
  storage?: Storage;
}): Promise<SyncDeviceNotificationsResult> {
  const cleanScope = (params.scopeId || '').trim();
  const status = getDeviceNotificationStatus();
  if (!cleanScope || !status.supported) {
    return { platform: status.platform, dispatchedCount: 0, scheduledBillsCount: 0 };
  }

  const alertsEnabled = isDeviceAlertsEnabled(params.data.profile.notifications, status.platform);
  const hideAmounts = Boolean(params.data.profile.hideAmounts);
  const alerts = computeInAppAlerts(params.data, params.currency);

  if (status.platform === 'android') {
    setAndroidDeviceNotificationsConfig(cleanScope, alertsEnabled, hideAmounts);
    const scheduledBills = alertsEnabled
      ? buildScheduledBillPayloads(params.data, params.currency)
      : [];
    syncAndroidScheduledBillReminders(cleanScope, JSON.stringify(scheduledBills));

    if (!alertsEnabled || status.permission !== 'granted' || !status.systemEnabled) {
      return {
        platform: 'android',
        dispatchedCount: 0,
        scheduledBillsCount: scheduledBills.length,
      };
    }

    let dispatched = 0;
    for (const alert of alerts) {
      const ok = showAndroidLocalNotification({
        scopeId: cleanScope,
        dedupeKey: alert.dedupeKey,
        channelKey: channelKeyForAlert(alert),
        title: alert.title,
        body: alert.systemDetail,
        route: isSafeAppRoute(alert.to),
        isTest: false,
        stableIdKey: alert.stableIdKey,
      });
      if (ok) dispatched += 1;
    }

    return {
      platform: 'android',
      dispatchedCount: dispatched,
      scheduledBillsCount: scheduledBills.length,
    };
  }

  if (status.platform === 'web') {
    if (!alertsEnabled || status.permission !== 'granted') {
      return { platform: 'web', dispatchedCount: 0, scheduledBillsCount: 0 };
    }

    const delivered = loadDeliveredAlertKeys(cleanScope, params.storage);
    let dispatched = 0;
    for (const alert of alerts) {
      if (delivered.has(alert.dedupeKey)) continue;
      const ok = await showWebSystemNotification({
        title: alert.title,
        body: alert.systemDetail,
        tag: alert.stableIdKey,
        route: alert.to,
      });
      if (ok) {
        saveDeliveredAlertKey(cleanScope, alert.dedupeKey, params.storage);
        dispatched += 1;
      }
    }

    return { platform: 'web', dispatchedCount: dispatched, scheduledBillsCount: 0 };
  }

  return { platform: status.platform, dispatchedCount: 0, scheduledBillsCount: 0 };
}

export async function sendTestDeviceNotification(params: {
  scopeId: string;
  hideAmounts: boolean;
}): Promise<boolean> {
  const cleanScope = (params.scopeId || '').trim();
  const status = getDeviceNotificationStatus();
  if (!cleanScope || !status.supported || status.permission !== 'granted' || !status.systemEnabled) {
    return false;
  }

  const title = 'PaisaBachao test reminder';
  const body = params.hideAmounts
    ? 'Mobile notifications are active — tap to view your bills.'
    : 'Bill, budget & alert notifications will appear right here.';

  if (status.platform === 'android') {
    setAndroidDeviceNotificationsConfig(cleanScope, true, params.hideAmounts);
    return showAndroidLocalNotification({
      scopeId: cleanScope,
      dedupeKey: `test:${Date.now()}`,
      channelKey: 'bill',
      title,
      body,
      route: '/app/bills',
      isTest: true,
      stableIdKey: 'pb-test-notification',
    });
  }

  if (status.platform === 'web') {
    return showWebSystemNotification({
      title,
      body,
      tag: 'pb-test-notification',
      route: '/app/bills',
    });
  }

  return false;
}
