/**
 * Strictly origin-restricted WebMessageListener client for Google Play In-App Updates
 * (flexible flow only; zero APK downloads or self-update mechanisms).
 */

export const APP_UPDATE_REQUEST_TIMEOUT_MS = 30_000;

export type AppUpdateInstallSource = 'play_store' | 'sideloaded';

export type AppUpdateState =
  | 'idle'
  | 'checking'
  | 'up_to_date'
  | 'available'
  | 'downloading'
  | 'downloaded'
  | 'installing'
  | 'cancelled'
  | 'unavailable_sideloaded'
  | 'error';

export interface AppUpdateStatusSnapshot {
  versionName: string;
  versionCode: number;
  installSource: AppUpdateInstallSource;
  state: AppUpdateState;
  availableVersionCode: number | null;
  bytesDownloaded: number;
  totalBytes: number;
  downloadPercent: number | null;
  message: string;
}

interface NativeUpdateMessageEvent {
  data?: unknown;
}

interface NativeUpdateBridgePort {
  postMessage: (message: string) => void;
  onmessage?: ((event: NativeUpdateMessageEvent) => void) | null;
}

type PendingUpdateResolver = (snapshot: AppUpdateStatusSnapshot | null) => void;
type UpdateEventListener = (snapshot: AppUpdateStatusSnapshot) => void;

const ALLOWED_STATES = new Set<AppUpdateState>([
  'idle',
  'checking',
  'up_to_date',
  'available',
  'downloading',
  'downloaded',
  'installing',
  'cancelled',
  'unavailable_sideloaded',
  'error',
]);

const pendingRequests = new Map<string, PendingUpdateResolver>();
const eventListeners = new Set<UpdateEventListener>();
let attachedPort: NativeUpdateBridgePort | null = null;
let previousOnMessage: ((event: NativeUpdateMessageEvent) => void) | null = null;

function getUpdateBridgePort(): NativeUpdateBridgePort | null {
  if (typeof window === 'undefined') return null;
  const candidate = (window as unknown as { PaisaBachaoUpdates?: NativeUpdateBridgePort })
    .PaisaBachaoUpdates;
  if (!candidate || typeof candidate.postMessage !== 'function') {
    return null;
  }
  return candidate;
}

export function isNativeAppUpdateBridgeAvailable(): boolean {
  return getUpdateBridgePort() !== null;
}

function generateRequestId(): string {
  const bytes = new Uint8Array(12);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return `upd_${Date.now()}_${Math.random().toString(16).slice(2, 10)}`;
}

export function parseAppUpdateSnapshot(raw: unknown): AppUpdateStatusSnapshot | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const rawState = typeof obj.state === 'string' ? (obj.state as AppUpdateState) : 'idle';
  const state: AppUpdateState = ALLOWED_STATES.has(rawState) ? rawState : 'error';
  const installSource: AppUpdateInstallSource =
    obj.installSource === 'play_store' ? 'play_store' : 'sideloaded';
  const versionName =
    typeof obj.versionName === 'string' && obj.versionName.trim() ? obj.versionName.trim() : '';
  const versionCode = Number.isFinite(Number(obj.versionCode)) ? Number(obj.versionCode) : 0;
  const availableVersionCode =
    obj.availableVersionCode !== undefined &&
    obj.availableVersionCode !== null &&
    Number.isFinite(Number(obj.availableVersionCode))
      ? Number(obj.availableVersionCode)
      : null;
  const bytesDownloaded = Math.max(0, Number(obj.bytesDownloaded) || 0);
  const totalBytes = Math.max(0, Number(obj.totalBytes) || 0);
  const rawPct =
    obj.downloadPercent !== undefined &&
    obj.downloadPercent !== null &&
    Number.isFinite(Number(obj.downloadPercent))
      ? Math.max(0, Math.min(100, Math.round(Number(obj.downloadPercent))))
      : null;
  const message = typeof obj.message === 'string' ? obj.message.trim() : '';

  return {
    versionName,
    versionCode,
    installSource,
    state,
    availableVersionCode,
    bytesDownloaded,
    totalBytes,
    downloadPercent: rawPct,
    message,
  };
}

function handleIncomingMessage(event: NativeUpdateMessageEvent): void {
  const raw = event?.data;
  if (typeof raw === 'string' && raw.length <= 16_384) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const record = parsed as Record<string, unknown>;
        const type = typeof record.type === 'string' ? record.type : '';
        if (type === 'update_result' || type === 'update_state') {
          const snapshot = parseAppUpdateSnapshot(record);
          if (snapshot) {
            if (type === 'update_result' && typeof record.requestId === 'string') {
              const resolver = pendingRequests.get(record.requestId);
              if (resolver) {
                pendingRequests.delete(record.requestId);
                resolver(snapshot);
              }
            }
            for (const listener of eventListeners) {
              listener(snapshot);
            }
            return;
          }
        }
      }
    } catch {
      // Ignore malformed payloads
    }
  }
  if (typeof previousOnMessage === 'function') {
    previousOnMessage(event);
  }
}

function ensurePortListenerAttached(port: NativeUpdateBridgePort): void {
  if (attachedPort === port && port.onmessage === handleIncomingMessage) {
    return;
  }
  previousOnMessage =
    typeof port.onmessage === 'function' && port.onmessage !== handleIncomingMessage
      ? port.onmessage
      : null;
  port.onmessage = handleIncomingMessage;
  attachedPort = port;
}

export function resetNativeAppUpdateBridgeStateForTests(): void {
  pendingRequests.clear();
  eventListeners.clear();
  attachedPort = null;
  previousOnMessage = null;
}

export function subscribeNativeAppUpdateEvents(listener: UpdateEventListener): () => void {
  const port = getUpdateBridgePort();
  if (port) {
    ensurePortListenerAttached(port);
  }
  eventListeners.add(listener);
  return () => {
    eventListeners.delete(listener);
  };
}

function sendUpdateCommand(
  type: 'get_status' | 'check_for_update' | 'start_flexible_update' | 'complete_update',
  timeoutMs = APP_UPDATE_REQUEST_TIMEOUT_MS,
): Promise<AppUpdateStatusSnapshot | null> {
  const port = getUpdateBridgePort();
  if (!port) return Promise.resolve(null);

  const requestId = generateRequestId();
  ensurePortListenerAttached(port);

  return new Promise<AppUpdateStatusSnapshot | null>((resolve) => {
    let settled = false;
    const finish = (snapshot: AppUpdateStatusSnapshot | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      pendingRequests.delete(requestId);
      resolve(snapshot);
    };

    const timer = window.setTimeout(() => finish(null), timeoutMs);
    pendingRequests.set(requestId, (snapshot) => finish(snapshot));

    try {
      port.postMessage(JSON.stringify({ type, requestId }));
    } catch {
      finish(null);
    }
  });
}

export function getNativeAppUpdateStatus(): Promise<AppUpdateStatusSnapshot | null> {
  return sendUpdateCommand('get_status', 5_000);
}

export function checkForNativeAppUpdate(): Promise<AppUpdateStatusSnapshot | null> {
  return sendUpdateCommand('check_for_update');
}

export function startNativeFlexibleUpdate(): Promise<AppUpdateStatusSnapshot | null> {
  return sendUpdateCommand('start_flexible_update');
}

export function completeNativeAppUpdate(): Promise<AppUpdateStatusSnapshot | null> {
  return sendUpdateCommand('complete_update');
}
