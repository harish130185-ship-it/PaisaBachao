import type { PaymentMethod } from '@/types/domain';
import { isSafeExternalAuthUrl } from './authRedirect';
import {
  isValidIsoCalendarDate,
  SUPPORTED_PAYMENT_SOURCES,
  sanitizeMerchantName,
  type ReviewTransactionDraft,
} from './paymentNotificationParser';

export interface AndroidBridgeStatus {
  platform: 'android';
  version: number;
  hostedOrigin: string | null;
  appVersionName?: string;
  appVersionCode?: number;
  nativeGoogleAuthAvailable?: boolean;
  nativeGoogleAuthConfigured?: boolean;
  nativeAppUpdateAvailable?: boolean;
  notificationAccessGranted: boolean;
  disclosureConsented: boolean;
  listenerEnabled: boolean;
  selectedSourceIds: string[];
  pendingCount: number;
}

export interface AndroidNotificationStatus {
  supported: boolean;
  permissionGranted: boolean;
  systemNotificationsEnabled: boolean;
  alertsEnabled: boolean;
  sdkInt: number;
}

interface NativeAndroidInterface {
  getBridgeInfo?: () => string;
  setDisclosureConsented?: (consented: boolean) => boolean;
  setListenerEnabled?: (enabled: boolean) => boolean;
  setSelectedSources?: (jsonArray: string) => boolean;
  setActiveProfileScope?: (scopeId: string) => boolean;
  openNotificationAccessSettings?: () => boolean;
  openExternalAuthUrl?: (url: string) => boolean;
  peekPendingSuggestions?: (expectedScopeId: string) => string;
  ackPendingSuggestions?: (expectedScopeId: string, idsJson: string) => boolean;
  drainPendingSuggestions?: () => string;
  clearPendingSuggestions?: () => boolean;
  clearPendingSuggestionsForScope?: (scopeId: string) => boolean;
  getNotificationStatus?: () => string;
  requestNotificationPermission?: () => boolean;
  openAppNotificationSettings?: () => boolean;
  setDeviceNotificationsConfig?: (scopeId: string, alertsEnabled: boolean, hideAmounts: boolean) => boolean;
  showLocalNotification?: (
    scopeId: string,
    dedupeKey: string,
    channelKey: string,
    title: string,
    body: string,
    route: string,
    isTest: boolean,
    stableIdKey: string,
  ) => boolean;
  syncScheduledBillReminders?: (scopeId: string, billsJson: string) => boolean;
  clearDeviceNotificationsForScope?: (scopeId: string) => boolean;
}

/**
 * Returns the native capture scope strictly:
 * - Signed-in user ID when authenticated.
 * - 'guest' ONLY when Guest Mode is explicitly enabled.
 * - '' (paused) when logged out with Guest Mode OFF or after session expiry.
 */
export function resolveNativeCaptureScope(userId: string | null | undefined, isGuest: boolean): string {
  const cleanUser = (userId || '').trim();
  if (cleanUser) return cleanUser;
  if (isGuest) return 'guest';
  return '';
}

function getNativeBridge(): NativeAndroidInterface | null {
  if (typeof window === 'undefined') return null;
  const candidate = (window as unknown as { PaisaBachaoAndroid?: NativeAndroidInterface })
    .PaisaBachaoAndroid;
  if (!candidate || typeof candidate.getBridgeInfo !== 'function') {
    return null;
  }
  return candidate;
}

/**
 * Returns true ONLY when running inside the real PaisaBachao Android native wrapper.
 * Web/PWA browsers always return false — never fake NotificationListenerService access.
 */
export function isAndroidNotificationBridgeAvailable(): boolean {
  return getNativeBridge() !== null;
}

export function getAndroidBridgeStatus(): AndroidBridgeStatus | null {
  const bridge = getNativeBridge();
  if (!bridge || typeof bridge.getBridgeInfo !== 'function') return null;
  try {
    const raw = bridge.getBridgeInfo();
    const parsed = JSON.parse(raw) as Partial<AndroidBridgeStatus>;
    if (parsed.platform !== 'android') return null;
    const validSourceIds = new Set(SUPPORTED_PAYMENT_SOURCES.map((s) => s.id));
    return {
      platform: 'android',
      version: Number(parsed.version) || 1,
      hostedOrigin:
        typeof parsed.hostedOrigin === 'string' && parsed.hostedOrigin.trim()
          ? parsed.hostedOrigin.trim()
          : null,
      appVersionName:
        typeof parsed.appVersionName === 'string' && parsed.appVersionName.trim()
          ? parsed.appVersionName.trim()
          : undefined,
      appVersionCode:
        typeof parsed.appVersionCode === 'number' && Number.isFinite(parsed.appVersionCode)
          ? parsed.appVersionCode
          : undefined,
      nativeGoogleAuthAvailable:
        typeof parsed.nativeGoogleAuthAvailable === 'boolean'
          ? parsed.nativeGoogleAuthAvailable
          : undefined,
      nativeGoogleAuthConfigured:
        typeof parsed.nativeGoogleAuthConfigured === 'boolean'
          ? parsed.nativeGoogleAuthConfigured
          : undefined,
      nativeAppUpdateAvailable:
        typeof parsed.nativeAppUpdateAvailable === 'boolean'
          ? parsed.nativeAppUpdateAvailable
          : undefined,
      notificationAccessGranted: Boolean(parsed.notificationAccessGranted),
      disclosureConsented: Boolean(parsed.disclosureConsented),
      listenerEnabled: Boolean(parsed.listenerEnabled),
      selectedSourceIds: Array.isArray(parsed.selectedSourceIds)
        ? parsed.selectedSourceIds.filter(
            (id): id is string => typeof id === 'string' && validSourceIds.has(id),
          )
        : [],
      pendingCount: Math.max(0, Number(parsed.pendingCount) || 0),
    };
  } catch {
    return null;
  }
}

export function openAndroidExternalAuthUrl(url: string): boolean {
  if (!isSafeExternalAuthUrl(url)) return false;
  const bridge = getNativeBridge();
  if (!bridge?.openExternalAuthUrl) return false;
  try {
    return Boolean(bridge.openExternalAuthUrl(url));
  } catch {
    return false;
  }
}

export function setAndroidActiveProfileScope(scopeId: string): boolean {
  const bridge = getNativeBridge();
  if (!bridge?.setActiveProfileScope) return false;
  try {
    return Boolean(bridge.setActiveProfileScope(scopeId));
  } catch {
    return false;
  }
}

export function setAndroidDisclosureConsented(consented: boolean): boolean {
  const bridge = getNativeBridge();
  if (!bridge?.setDisclosureConsented) return false;
  try {
    return Boolean(bridge.setDisclosureConsented(consented));
  } catch {
    return false;
  }
}

export function setAndroidListenerEnabled(enabled: boolean): boolean {
  const bridge = getNativeBridge();
  if (!bridge?.setListenerEnabled) return false;
  try {
    return Boolean(bridge.setListenerEnabled(enabled));
  } catch {
    return false;
  }
}

export function setAndroidSelectedSources(sourceIds: string[]): boolean {
  const bridge = getNativeBridge();
  if (!bridge?.setSelectedSources) return false;
  const allow = new Set(SUPPORTED_PAYMENT_SOURCES.map((s) => s.id));
  const filtered = sourceIds.filter((id) => allow.has(id));
  try {
    return Boolean(bridge.setSelectedSources(JSON.stringify(filtered)));
  } catch {
    return false;
  }
}

export function openAndroidNotificationAccessSettings(): boolean {
  const bridge = getNativeBridge();
  if (!bridge?.openNotificationAccessSettings) return false;
  try {
    return Boolean(bridge.openNotificationAccessSettings());
  } catch {
    return false;
  }
}

export function clearAndroidPendingSuggestions(): boolean {
  const bridge = getNativeBridge();
  if (!bridge?.clearPendingSuggestions) return false;
  try {
    return Boolean(bridge.clearPendingSuggestions());
  } catch {
    return false;
  }
}

export function clearAndroidPendingSuggestionsForScope(scopeId: string): boolean {
  const clean = (scopeId || '').trim();
  if (!clean) return false;
  const bridge = getNativeBridge();
  if (!bridge?.clearPendingSuggestionsForScope) return false;
  try {
    return Boolean(bridge.clearPendingSuggestionsForScope(clean));
  } catch {
    return false;
  }
}

const ALLOWED_METHODS = new Set<PaymentMethod>(['upi', 'cash', 'card', 'netbanking', 'wallet', 'other']);

/**
 * Sanitizes raw JSON returned by the native Android bridge and drops any unexpected fields
 * so raw notification text, OTPs, account/card numbers, or full UPI IDs can never enter Web state.
 */
export function parseSanitizedNativeDraftList(raw: string): ReviewTransactionDraft[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];

    const out: ReviewTransactionDraft[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim().slice(0, 80) : '';
      const amount = Number(obj.amount);
      if (!id || !Number.isFinite(amount) || amount <= 0) continue;

      const sourceAppId = typeof obj.sourceAppId === 'string' ? obj.sourceAppId : '';
      const knownSource = SUPPORTED_PAYMENT_SOURCES.find((s) => s.id === sourceAppId);
      if (!knownSource) continue;

      const rawMethod =
        typeof obj.paymentMethod === 'string'
          ? (obj.paymentMethod as PaymentMethod)
          : knownSource.defaultMethod;
      const paymentMethod = ALLOWED_METHODS.has(rawMethod) ? rawMethod : knownSource.defaultMethod;
      const mergedSources = Array.isArray(obj.mergedSources)
        ? obj.mergedSources
            .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
            .slice(0, 5)
        : [knownSource.label];
      const refHash =
        typeof obj.refHash === 'string' && /^[a-f0-9]{16,64}$/i.test(obj.refHash)
          ? obj.refHash.toLowerCase()
          : null;
      const mergedRefHashes = Array.isArray(obj.mergedRefHashes)
        ? obj.mergedRefHashes.filter(
            (h): h is string => typeof h === 'string' && /^[a-f0-9]{16,64}$/i.test(h),
          )
        : refHash
          ? [refHash]
          : [];
      const occurredAt =
        typeof obj.occurredAt === 'string' && !Number.isNaN(Date.parse(obj.occurredAt))
          ? obj.occurredAt
          : new Date().toISOString();
      const validDate =
        typeof obj.date === 'string' && isValidIsoCalendarDate(obj.date) ? obj.date : '';
      const dateNeedsConfirmation = Boolean(obj.dateNeedsConfirmation) || !validDate;
      const rawDateSource = obj.dateSource;
      const dateSource: ReviewTransactionDraft['dateSource'] =
        rawDateSource === 'alert_text' ||
        rawDateSource === 'notification_time' ||
        rawDateSource === 'inferred_year' ||
        rawDateSource === 'user_confirmed' ||
        rawDateSource === 'missing'
          ? rawDateSource
          : validDate
            ? 'notification_time'
            : 'missing';

      out.push({
        id,
        amount: Math.round((amount + Number.EPSILON) * 100) / 100,
        merchant: sanitizeMerchantName(typeof obj.merchant === 'string' ? obj.merchant : ''),
        sourceAppId: knownSource.id,
        sourceLabel: mergedSources.join(' + ') || knownSource.label,
        mergedSources: mergedSources.length > 0 ? mergedSources : [knownSource.label],
        paymentMethod,
        category:
          typeof obj.category === 'string' && obj.category.trim()
            ? obj.category.trim().slice(0, 40)
            : 'Other',
        occurredAt,
        date: validDate,
        dateNeedsConfirmation,
        dateSource,
        refHash,
        mergedRefHashes,
        possibleDuplicate: Boolean(obj.possibleDuplicate),
        duplicateGroupId:
          typeof obj.duplicateGroupId === 'string' ? obj.duplicateGroupId.slice(0, 80) : null,
        duplicateReason:
          obj.duplicateReason === 'pending_match' || obj.duplicateReason === 'existing_expense'
            ? obj.duplicateReason
            : null,
        approvalClientMutationId: `review-draft-${id}`,
        status: 'pending',
      });
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * Non-destructive read from the native Android queue (two-phase Peek + Ack).
 * Items remain in the native queue until ackAndroidPendingSuggestions() confirms local persistence.
 */
export function peekAndroidPendingSuggestions(expectedScopeId: string): ReviewTransactionDraft[] {
  const clean = (expectedScopeId || '').trim();
  if (!clean) return [];
  const bridge = getNativeBridge();
  if (!bridge) return [];
  try {
    if (typeof bridge.peekPendingSuggestions === 'function') {
      return parseSanitizedNativeDraftList(bridge.peekPendingSuggestions(clean));
    }
    return [];
  } catch {
    return [];
  }
}

export function ackAndroidPendingSuggestions(expectedScopeId: string, ids: string[]): boolean {
  const clean = (expectedScopeId || '').trim();
  if (!clean || ids.length === 0) return false;
  const bridge = getNativeBridge();
  if (!bridge?.ackPendingSuggestions) return false;
  try {
    return Boolean(bridge.ackPendingSuggestions(clean, JSON.stringify(ids)));
  } catch {
    return false;
  }
}

/**
 * Legacy helper preserved for compatibility; prefer peek + ack via syncAndroidQueueAndLoadDrafts.
 */
export function drainAndroidPendingSuggestions(): ReviewTransactionDraft[] {
  const bridge = getNativeBridge();
  if (!bridge?.drainPendingSuggestions) return [];
  try {
    return parseSanitizedNativeDraftList(bridge.drainPendingSuggestions());
  } catch {
    return [];
  }
}

export function isAndroidLocalNotificationBridgeAvailable(): boolean {
  const bridge = getNativeBridge();
  return Boolean(bridge && typeof bridge.showLocalNotification === 'function');
}

export function getAndroidNotificationStatus(): AndroidNotificationStatus | null {
  const bridge = getNativeBridge();
  if (!bridge || typeof bridge.getNotificationStatus !== 'function') return null;
  try {
    const parsed = JSON.parse(bridge.getNotificationStatus()) as Partial<AndroidNotificationStatus>;
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      supported: Boolean(parsed.supported),
      permissionGranted: Boolean(parsed.permissionGranted),
      systemNotificationsEnabled: Boolean(parsed.systemNotificationsEnabled),
      alertsEnabled: parsed.alertsEnabled !== false,
      sdkInt: Number(parsed.sdkInt) || 0,
    };
  } catch {
    return null;
  }
}

export function requestAndroidNotificationPermission(): boolean {
  const bridge = getNativeBridge();
  if (!bridge?.requestNotificationPermission) return false;
  try {
    return Boolean(bridge.requestNotificationPermission());
  } catch {
    return false;
  }
}

export function openAndroidAppNotificationSettings(): boolean {
  const bridge = getNativeBridge();
  if (!bridge?.openAppNotificationSettings) return false;
  try {
    return Boolean(bridge.openAppNotificationSettings());
  } catch {
    return false;
  }
}

export function setAndroidDeviceNotificationsConfig(
  scopeId: string,
  alertsEnabled: boolean,
  hideAmounts: boolean,
): boolean {
  const bridge = getNativeBridge();
  if (!bridge?.setDeviceNotificationsConfig) return false;
  try {
    return Boolean(bridge.setDeviceNotificationsConfig(scopeId, alertsEnabled, hideAmounts));
  } catch {
    return false;
  }
}

export function showAndroidLocalNotification(params: {
  scopeId: string;
  dedupeKey: string;
  channelKey: 'bill' | 'alert' | 'draft';
  title: string;
  body: string;
  route: string;
  isTest?: boolean;
  stableIdKey?: string;
}): boolean {
  const bridge = getNativeBridge();
  if (!bridge?.showLocalNotification) return false;
  try {
    return Boolean(
      bridge.showLocalNotification(
        params.scopeId,
        params.dedupeKey,
        params.channelKey,
        params.title,
        params.body,
        params.route,
        Boolean(params.isTest),
        params.stableIdKey ?? '',
      ),
    );
  } catch {
    return false;
  }
}

export function syncAndroidScheduledBillReminders(scopeId: string, billsJson: string): boolean {
  const bridge = getNativeBridge();
  if (!bridge?.syncScheduledBillReminders) return false;
  try {
    return Boolean(bridge.syncScheduledBillReminders(scopeId, billsJson));
  } catch {
    return false;
  }
}

export function clearAndroidDeviceNotificationsForScope(scopeId: string): boolean {
  const bridge = getNativeBridge();
  if (!bridge?.clearDeviceNotificationsForScope) return false;
  try {
    return Boolean(bridge.clearDeviceNotificationsForScope(scopeId));
  } catch {
    return false;
  }
}
