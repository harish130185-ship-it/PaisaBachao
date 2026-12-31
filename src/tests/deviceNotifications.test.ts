import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildScheduledBillPayloads,
  computeInAppAlerts,
  isSafeAppRoute,
} from '@/lib/alerts';
import {
  clearDeviceNotificationState,
  isDeviceAlertsEnabled,
  loadDeliveredAlertKeys,
  syncDeviceNotifications,
} from '@/lib/deviceNotifications';
import { createDefaultAppState } from '@/lib/migrationV1';
import { currentMonthPrefix, todayIso } from '@/lib/format';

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

describe('Unified in-app alerts & mobile/browser notifications', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sanitizes notification tap routes strictly to /app paths', () => {
    expect(isSafeAppRoute('/app/bills')).toBe('/app/bills');
    expect(isSafeAppRoute('/app/expenses?tab=review')).toBe('/app/expenses?tab=review');
    expect(isSafeAppRoute('https://evil.example/app')).toBe('/app');
    expect(isSafeAppRoute('//evil.example/app')).toBe('/app');
    expect(isSafeAppRoute('/login')).toBe('/app');
    expect(isSafeAppRoute(null)).toBe('/app');
  });

  it('computes budget, bill, and wishlist alerts and respects preferences and hideAmounts', () => {
    const state = createDefaultAppState();
    const tz = state.profile.timezone;
    const today = todayIso(tz);
    const month = currentMonthPrefix(tz);

    state.profile.monthlyBudget = 1000;
    state.profile.hideAmounts = true;
    state.expenses = [
      {
        id: 'exp-1',
        amount: 900,
        category: 'Grocery',
        description: 'DMart',
        memberLabel: 'Self',
        date: today,
        visibility: 'private',
        isRecurring: false,
        paymentMethod: 'upi',
        transactionType: 'expense',
        createdAt: new Date().toISOString(),
      },
    ];
    state.billReminders = [
      {
        id: 'bill-due',
        title: 'Electricity Bill',
        category: 'Electricity',
        amount: 1450,
        dueDate: today,
        frequency: 'monthly',
        reminderDaysBefore: 3,
        isPaid: false,
        paymentHistory: [],
      },
      {
        id: 'bill-paid',
        title: 'Paid Rent',
        category: 'Rent',
        amount: 10000,
        dueDate: today,
        frequency: 'monthly',
        reminderDaysBefore: 3,
        isPaid: true,
        paymentHistory: [],
      },
    ];
    state.wishlist = [
      {
        id: 'wish-1',
        name: 'Mixer Grinder',
        targetPrice: 2500,
        currentPrice: 2200,
        priceHistory: [],
        notifyChannel: 'in_app',
        isPaused: false,
        dataSource: 'manual',
        lastCheckedAt: new Date().toISOString(),
      },
    ];

    const alerts = computeInAppAlerts(state, 'INR');
    expect(alerts.map((a) => a.id)).toEqual(['budget-near', 'rem-bill-due', 'wish-wish-1']);

    const billAlert = alerts.find((a) => a.id === 'rem-bill-due');
    expect(billAlert?.title).toBe('Bill due: Electricity Bill');
    expect(billAlert?.dedupeKey).toBe(`bill:bill-due:${today}`);
    expect(billAlert?.stableIdKey).toBe('bill:bill-due');
    expect(billAlert?.systemDetail).not.toContain('1,450');
    expect(billAlert?.systemDetail).toContain('Due today');

    const budgetAlert = alerts.find((a) => a.id === 'budget-near');
    expect(budgetAlert?.dedupeKey).toBe(`budget-near:${month}`);
    expect(budgetAlert?.systemDetail).not.toContain('90%');

    const wishAlert = alerts.find((a) => a.id === 'wish-wish-1');
    expect(wishAlert?.systemDetail).not.toContain('2,200');

    // Turning toggles off suppresses corresponding alerts and scheduled bills
    state.profile.notifications.budgetAlerts = false;
    state.profile.notifications.billReminders = false;
    expect(computeInAppAlerts(state, 'INR').map((a) => a.id)).toEqual(['wish-wish-1']);
    expect(buildScheduledBillPayloads(state, 'INR')).toEqual([]);
  });

  it('defaults Android alerts ON before prompt and respects explicit pause on both platforms', () => {
    expect(
      isDeviceAlertsEnabled(
        {
          budgetAlerts: true,
          billReminders: true,
          priceDrops: false,
          emailDigest: false,
          pushPermissionAsked: false,
          pushEnabled: false,
        },
        'android',
      ),
    ).toBe(true);
    expect(
      isDeviceAlertsEnabled(
        {
          budgetAlerts: true,
          billReminders: true,
          priceDrops: false,
          emailDigest: false,
          pushPermissionAsked: false,
          pushEnabled: false,
        },
        'web',
      ),
    ).toBe(false);
    expect(
      isDeviceAlertsEnabled(
        {
          budgetAlerts: true,
          billReminders: true,
          priceDrops: false,
          emailDigest: false,
          pushPermissionAsked: true,
          pushEnabled: false,
        },
        'android',
      ),
    ).toBe(false);
  });

  it('dispatches Web notifications via ServiceWorker.showNotification and deduplicates per scope', async () => {
    const showNotification = vi.fn().mockResolvedValue(undefined);
    const storage = createMemoryStorage();

    function FakeNotification() {}
    (FakeNotification as unknown as { permission: string }).permission = 'granted';

    vi.stubGlobal('window', {
      Notification: FakeNotification,
      location: { pathname: '/app', search: '', assign: vi.fn() },
      focus: vi.fn(),
    });
    vi.stubGlobal('navigator', {
      serviceWorker: {
        getRegistration: vi.fn().mockResolvedValue({ showNotification }),
      },
    });

    const state = createDefaultAppState();
    const today = todayIso(state.profile.timezone);
    state.profile.notifications.pushPermissionAsked = true;
    state.profile.notifications.pushEnabled = true;
    state.billReminders = [
      {
        id: 'wifi',
        title: 'Broadband Bill',
        category: 'Internet',
        amount: 799,
        dueDate: today,
        frequency: 'monthly',
        reminderDaysBefore: 3,
        isPaid: false,
        paymentHistory: [],
      },
    ];

    const first = await syncDeviceNotifications({
      scopeId: 'user-1',
      data: state,
      currency: 'INR',
      storage,
    });
    expect(first).toEqual({ platform: 'web', dispatchedCount: 1, scheduledBillsCount: 0 });
    expect(showNotification).toHaveBeenCalledTimes(1);
    expect(showNotification).toHaveBeenCalledWith(
      'Bill due: Broadband Bill',
      expect.objectContaining({
        tag: 'bill:wifi',
        data: { url: '/app/bills' },
      }),
    );
    expect(loadDeliveredAlertKeys('user-1', storage).has(`bill:wifi:${today}`)).toBe(true);

    // Second run on same day must NOT spam duplicate notification
    const second = await syncDeviceNotifications({
      scopeId: 'user-1',
      data: state,
      currency: 'INR',
      storage,
    });
    expect(second.dispatchedCount).toBe(0);
    expect(showNotification).toHaveBeenCalledTimes(1);

    // Clearing scope removes dedupe history
    clearDeviceNotificationState('user-1', storage);
    expect(loadDeliveredAlertKeys('user-1', storage).size).toBe(0);
  });

  it('syncs scheduled bills and dispatches local alerts via the Android native bridge', async () => {
    const configCalls: Array<[string, boolean, boolean]> = [];
    const syncCalls: Array<[string, string]> = [];
    const showCalls: Array<{ scopeId: string; dedupeKey: string; channelKey: string; route: string; stableIdKey: string }> = [];
    const clearCalls: string[] = [];

    vi.stubGlobal('window', {
      PaisaBachaoAndroid: {
        getBridgeInfo: () => JSON.stringify({ platform: 'android', version: 3 }),
        getNotificationStatus: () =>
          JSON.stringify({
            supported: true,
            permissionGranted: true,
            systemNotificationsEnabled: true,
            alertsEnabled: true,
            sdkInt: 35,
          }),
        setDeviceNotificationsConfig: (scopeId: string, enabled: boolean, hideAmounts: boolean) => {
          configCalls.push([scopeId, enabled, hideAmounts]);
          return true;
        },
        syncScheduledBillReminders: (scopeId: string, billsJson: string) => {
          syncCalls.push([scopeId, billsJson]);
          return true;
        },
        showLocalNotification: (
          scopeId: string,
          dedupeKey: string,
          channelKey: string,
          _title: string,
          _body: string,
          route: string,
          _isTest: boolean,
          stableIdKey: string,
        ) => {
          showCalls.push({ scopeId, dedupeKey, channelKey, route, stableIdKey });
          return true;
        },
        clearDeviceNotificationsForScope: (scopeId: string) => {
          clearCalls.push(scopeId);
          return true;
        },
      },
    });

    const state = createDefaultAppState();
    const today = todayIso(state.profile.timezone);
    state.billReminders = [
      {
        id: 'rent-1',
        title: 'House Rent',
        category: 'Rent',
        amount: 12000,
        dueDate: today,
        frequency: 'monthly',
        reminderDaysBefore: 3,
        isPaid: false,
        paymentHistory: [],
      },
    ];

    const res = await syncDeviceNotifications({
      scopeId: 'user-android',
      data: state,
      currency: 'INR',
    });

    expect(res).toEqual({ platform: 'android', dispatchedCount: 1, scheduledBillsCount: 1 });
    expect(configCalls).toEqual([['user-android', true, false]]);
    expect(syncCalls).toHaveLength(1);
    expect(JSON.parse(syncCalls[0]![1])).toEqual([
      expect.objectContaining({ id: 'rent-1', title: 'House Rent', dueDate: today }),
    ]);
    expect(showCalls).toEqual([
      {
        scopeId: 'user-android',
        dedupeKey: `bill:rent-1:${today}`,
        channelKey: 'bill',
        route: '/app/bills',
        stableIdKey: 'bill:rent-1',
      },
    ]);

    clearDeviceNotificationState('user-android');
    expect(clearCalls).toEqual(['user-android']);
  });

  it('stops dispatch and clears scheduled bills when paused or OS permission is denied', async () => {
    const configCalls: Array<[string, boolean, boolean]> = [];
    const syncCalls: Array<[string, string]> = [];
    const showCalls: string[] = [];

    let permissionGranted = true;
    vi.stubGlobal('window', {
      PaisaBachaoAndroid: {
        getBridgeInfo: () => JSON.stringify({ platform: 'android', version: 3 }),
        getNotificationStatus: () =>
          JSON.stringify({
            supported: true,
            permissionGranted,
            systemNotificationsEnabled: permissionGranted,
            alertsEnabled: true,
            sdkInt: 36,
          }),
        setDeviceNotificationsConfig: (scopeId: string, enabled: boolean, hideAmounts: boolean) => {
          configCalls.push([scopeId, enabled, hideAmounts]);
          return true;
        },
        syncScheduledBillReminders: (scopeId: string, billsJson: string) => {
          syncCalls.push([scopeId, billsJson]);
          return true;
        },
        showLocalNotification: (_s: string, dedupeKey: string) => {
          showCalls.push(dedupeKey);
          return true;
        },
      },
    });

    const state = createDefaultAppState();
    const today = todayIso(state.profile.timezone);
    state.profile.hideAmounts = true;
    state.profile.notifications.pushPermissionAsked = true;
    state.profile.notifications.pushEnabled = false;
    state.billReminders = [
      {
        id: 'gas-1',
        title: 'Gas Cylinder',
        category: 'Gas',
        amount: 950,
        dueDate: today,
        frequency: 'monthly',
        reminderDaysBefore: 3,
        isPaid: false,
        paymentHistory: [],
      },
    ];

    // Paused -> config disabled, empty scheduled list, zero notifications posted
    const pausedRes = await syncDeviceNotifications({
      scopeId: 'user-paused',
      data: state,
      currency: 'INR',
    });
    expect(pausedRes).toEqual({ platform: 'android', dispatchedCount: 0, scheduledBillsCount: 0 });
    expect(configCalls[0]).toEqual(['user-paused', false, true]);
    expect(syncCalls[0]).toEqual(['user-paused', '[]']);
    expect(showCalls).toEqual([]);

    // Resume alerts with hideAmounts=true but revoke OS permission -> schedules redacted payload, posts 0
    state.profile.notifications.pushEnabled = true;
    permissionGranted = false;
    const deniedRes = await syncDeviceNotifications({
      scopeId: 'user-denied',
      data: state,
      currency: 'INR',
    });
    expect(deniedRes).toEqual({ platform: 'android', dispatchedCount: 0, scheduledBillsCount: 1 });
    const redactedPayload = JSON.parse(syncCalls[1]![1]) as Array<{ detail: string }>;
    expect(redactedPayload[0]!.detail).not.toContain('950');
    expect(redactedPayload[0]!.detail).not.toContain('₹');
    expect(showCalls).toEqual([]);
  });
});
