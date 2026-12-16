import type { PaymentMethod } from '@/types/domain';
import {
  SUPPORTED_PAYMENT_SOURCES,
  sanitizeMerchantName,
  type ReviewTransactionDraft,
} from './paymentNotificationParser';

export interface AndroidBridgeStatus {
  platform: 'android';
  version: number;
  notificationAccessGranted: boolean;
  disclosureConsented: boolean;
  listenerEnabled: boolean;
  selectedSourceIds: string[];
  pendingCount: number;
}

interface NativeAndroidInterface {
  getBridgeInfo?: () => string;
  setDisclosureConsented?: (consented: boolean) => boolean;
  setListenerEnabled?: (enabled: boolean) => boolean;
  setSelectedSources?: (jsonArray: string) => boolean;
  setActiveProfileScope?: (scopeId: string) => boolean;
  openNotificationAccessSettings?: () => boolean;
  drainPendingSuggestions?: () => string;
  clearPendingSuggestions?: () => boolean;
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
      notificationAccessGranted: Boolean(parsed.notificationAccessGranted),
      disclosureConsented: Boolean(parsed.disclosureConsented),
      listenerEnabled: Boolean(parsed.listenerEnabled),
      selectedSourceIds: Array.isArray(parsed.selectedSourceIds)
        ? parsed.selectedSourceIds.filter((id): id is string => typeof id === 'string' && validSourceIds.has(id))
        : [],
      pendingCount: Math.max(0, Number(parsed.pendingCount) || 0),
    };
  } catch {
    return null;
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

const ALLOWED_METHODS = new Set<PaymentMethod>(['upi', 'cash', 'card', 'netbanking', 'wallet', 'other']);

/**
 * Drains ONLY sanitized draft objects from the native Android queue and drops any unexpected fields
 * so raw notification text, OTPs, account/card numbers, or full UPI IDs can never enter Web state.
 */
export function drainAndroidPendingSuggestions(): ReviewTransactionDraft[] {
  const bridge = getNativeBridge();
  if (!bridge?.drainPendingSuggestions) return [];
  try {
    const raw = bridge.drainPendingSuggestions();
    if (!raw) return [];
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

      const rawMethod = typeof obj.paymentMethod === 'string' ? (obj.paymentMethod as PaymentMethod) : knownSource.defaultMethod;
      const paymentMethod = ALLOWED_METHODS.has(rawMethod) ? rawMethod : knownSource.defaultMethod;
      const mergedSources = Array.isArray(obj.mergedSources)
        ? obj.mergedSources.filter((s): s is string => typeof s === 'string' && s.trim().length > 0).slice(0, 5)
        : [knownSource.label];
      const refHash =
        typeof obj.refHash === 'string' && /^[a-f0-9]{16,64}$/i.test(obj.refHash)
          ? obj.refHash.toLowerCase()
          : null;
      const mergedRefHashes = Array.isArray(obj.mergedRefHashes)
        ? obj.mergedRefHashes.filter((h): h is string => typeof h === 'string' && /^[a-f0-9]{16,64}$/i.test(h))
        : refHash
          ? [refHash]
          : [];
      const occurredAt =
        typeof obj.occurredAt === 'string' && !Number.isNaN(Date.parse(obj.occurredAt))
          ? obj.occurredAt
          : new Date().toISOString();
      const date =
        typeof obj.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(obj.date)
          ? obj.date
          : occurredAt.slice(0, 10);

      out.push({
        id,
        amount: Math.round((amount + Number.EPSILON) * 100) / 100,
        merchant: sanitizeMerchantName(typeof obj.merchant === 'string' ? obj.merchant : ''),
        sourceAppId: knownSource.id,
        sourceLabel: mergedSources.join(' + ') || knownSource.label,
        mergedSources: mergedSources.length > 0 ? mergedSources : [knownSource.label],
        paymentMethod,
        category: typeof obj.category === 'string' && obj.category.trim() ? obj.category.trim().slice(0, 40) : 'Other',
        occurredAt,
        date,
        refHash,
        mergedRefHashes,
        possibleDuplicate: Boolean(obj.possibleDuplicate),
        duplicateGroupId: typeof obj.duplicateGroupId === 'string' ? obj.duplicateGroupId.slice(0, 80) : null,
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
