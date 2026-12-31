/**
 * Strictly origin-restricted WebMessageListener client for native Android Google Sign-In.
 *
 * Security invariants:
 * - Uses window.PaisaBachaoAuth injected by WebViewCompat.addWebMessageListener
 *   strictly for https://appassets.androidplatform.net (main frame only).
 * - Never logs or exposes Google ID tokens or raw nonces in URLs, storage, or errors.
 * - Correlates replies using a single-use cryptographically random requestId.
 */

export const NATIVE_GOOGLE_AUTH_TIMEOUT_MS = 120_000;
export const NATIVE_GOOGLE_SIGN_OUT_TIMEOUT_MS = 3_000;

interface NativeAuthMessageEvent {
  data?: unknown;
}

interface NativeAuthBridgePort {
  postMessage: (message: string) => void;
  onmessage?: ((event: NativeAuthMessageEvent) => void) | null;
}

export type NativeGoogleSignInResult =
  | { status: 'success'; idToken: string; nonce: string }
  | { status: 'cancelled'; message: string }
  | { status: 'busy'; message: string }
  | { status: 'error'; code: string; message: string };

export class NativeGoogleAuthCancelledError extends Error {
  constructor(message = 'Google sign-in was cancelled.') {
    super(message);
    this.name = 'NativeGoogleAuthCancelledError';
  }
}

export class NativeGoogleAuthBusyError extends Error {
  constructor(message = 'Google sign-in is already open. Please finish or cancel it first.') {
    super(message);
    this.name = 'NativeGoogleAuthBusyError';
  }
}

type PendingResolver = (payload: Record<string, unknown>) => void;

const pendingRequests = new Map<string, PendingResolver>();
let attachedPort: NativeAuthBridgePort | null = null;
let previousOnMessage: ((event: NativeAuthMessageEvent) => void) | null = null;
let activeSignInRequestId: string | null = null;

function getAuthBridgePort(): NativeAuthBridgePort | null {
  if (typeof window === 'undefined') return null;
  const candidate = (window as unknown as { PaisaBachaoAuth?: NativeAuthBridgePort })
    .PaisaBachaoAuth;
  if (!candidate || typeof candidate.postMessage !== 'function') {
    return null;
  }
  return candidate;
}

export function isNativeGoogleAuthBridgeAvailable(): boolean {
  return getAuthBridgePort() !== null;
}

export function generateAuthRequestId(): string {
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    throw new Error('Secure random generator is unavailable in this environment.');
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function handleIncomingMessage(event: NativeAuthMessageEvent): void {
  const raw = event?.data;
  if (typeof raw === 'string' && raw.length <= 32_768) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const record = parsed as Record<string, unknown>;
        const requestId = typeof record.requestId === 'string' ? record.requestId : '';
        const resolver = requestId ? pendingRequests.get(requestId) : undefined;
        if (resolver) {
          pendingRequests.delete(requestId);
          resolver(record);
          return;
        }
      }
    } catch {
      // Ignore malformed messages without logging potentially sensitive payloads
    }
  }
  if (typeof previousOnMessage === 'function') {
    previousOnMessage(event);
  }
}

function ensurePortListenerAttached(port: NativeAuthBridgePort): void {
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

export function resetNativeGoogleAuthBridgeStateForTests(): void {
  pendingRequests.clear();
  activeSignInRequestId = null;
  attachedPort = null;
  previousOnMessage = null;
}

export function requestNativeGoogleIdToken(options?: {
  timeoutMs?: number;
}): Promise<NativeGoogleSignInResult> {
  const port = getAuthBridgePort();
  if (!port) {
    return Promise.resolve({
      status: 'error',
      code: 'bridge_unavailable',
      message:
        'Native Google sign-in requires an updated Android System WebView. Please update it or continue with Email or Guest Mode.',
    });
  }

  if (activeSignInRequestId !== null) {
    return Promise.resolve({
      status: 'busy',
      message: 'Google sign-in is already open. Please finish or cancel it first.',
    });
  }

  let requestId: string;
  try {
    requestId = generateAuthRequestId();
  } catch {
    return Promise.resolve({
      status: 'error',
      code: 'crypto_unavailable',
      message: 'Could not start secure Google sign-in on this device. Please use Email sign-in.',
    });
  }

  const timeoutMs = options?.timeoutMs ?? NATIVE_GOOGLE_AUTH_TIMEOUT_MS;
  activeSignInRequestId = requestId;
  ensurePortListenerAttached(port);

  return new Promise<NativeGoogleSignInResult>((resolve) => {
    let settled = false;
    const finish = (result: NativeGoogleSignInResult) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      pendingRequests.delete(requestId);
      if (activeSignInRequestId === requestId) {
        activeSignInRequestId = null;
      }
      resolve(result);
    };

    const timer = window.setTimeout(() => {
      finish({
        status: 'error',
        code: 'timeout',
        message: 'Google sign-in timed out. Please tap Retry.',
      });
    }, timeoutMs);

    pendingRequests.set(requestId, (record) => {
      if (record.type !== 'google_sign_in_result') {
        finish({
          status: 'error',
          code: 'unexpected_response',
          message: 'Could not verify the Google sign-in response. Please tap Retry.',
        });
        return;
      }

      const status = typeof record.status === 'string' ? record.status : 'error';
      if (status === 'cancelled') {
        finish({
          status: 'cancelled',
          message:
            typeof record.message === 'string' && record.message.trim()
              ? record.message.trim()
              : 'Google sign-in was cancelled.',
        });
        return;
      }

      if (status === 'busy') {
        finish({
          status: 'busy',
          message:
            typeof record.message === 'string' && record.message.trim()
              ? record.message.trim()
              : 'Google sign-in is already open. Please finish or cancel it first.',
        });
        return;
      }

      if (status === 'success') {
        const idToken = typeof record.idToken === 'string' ? record.idToken.trim() : '';
        const nonce = typeof record.nonce === 'string' ? record.nonce.trim() : '';
        if (!idToken || !nonce) {
          finish({
            status: 'error',
            code: 'invalid_token',
            message: 'Could not verify your Google account token. Please tap Retry.',
          });
          return;
        }
        finish({ status: 'success', idToken, nonce });
        return;
      }

      finish({
        status: 'error',
        code: typeof record.code === 'string' ? record.code : 'auth_error',
        message:
          typeof record.message === 'string' && record.message.trim()
            ? record.message.trim()
            : 'Could not complete Google sign-in. Please tap Retry or continue with Email or Guest Mode.',
      });
    });

    try {
      port.postMessage(JSON.stringify({ type: 'google_sign_in', requestId }));
    } catch {
      finish({
        status: 'error',
        code: 'bridge_error',
        message: 'Could not open Google sign-in. Please tap Retry or continue with Email or Guest Mode.',
      });
    }
  });
}

/**
 * Best-effort clear of Android Credential Manager state on sign-out so the
 * next login always displays the account chooser without silent auto-login.
 */
export function clearNativeGoogleCredentialState(options?: {
  timeoutMs?: number;
}): Promise<boolean> {
  const port = getAuthBridgePort();
  if (!port) return Promise.resolve(false);

  let requestId: string;
  try {
    requestId = generateAuthRequestId();
  } catch {
    return Promise.resolve(false);
  }

  const timeoutMs = options?.timeoutMs ?? NATIVE_GOOGLE_SIGN_OUT_TIMEOUT_MS;
  ensurePortListenerAttached(port);

  return new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      pendingRequests.delete(requestId);
      resolve(ok);
    };

    const timer = window.setTimeout(() => finish(false), timeoutMs);
    pendingRequests.set(requestId, (record) => {
      finish(record.type === 'google_sign_out_result' && record.status === 'success');
    });

    try {
      port.postMessage(JSON.stringify({ type: 'google_sign_out', requestId }));
    } catch {
      finish(false);
    }
  });
}

/**
 * Maps Supabase signInWithIdToken errors into clear, non-sensitive user guidance.
 */
export function toReadableNativeGoogleSupabaseError(rawMessage?: string | null): string {
  const msg = (rawMessage || '').trim();
  const lower = msg.toLowerCase();

  if (lower.includes('nonce')) {
    return 'Google sign-in security check failed (nonce mismatch). Please tap Retry.';
  }
  if (lower.includes('audience') || lower.includes('client_id') || lower.includes('invalid id token')) {
    return 'Google sign-in configuration did not match the server. Please contact support or continue with Email.';
  }
  if (lower.includes('provider') && lower.includes('disabled')) {
    return 'Google sign-in is currently disabled. Please continue with Email or Guest Mode.';
  }
  if (
    lower.includes('failed to fetch') ||
    lower.includes('network') ||
    lower.includes('timeout') ||
    lower.includes('fetch')
  ) {
    return 'Check your internet connection and tap Retry to sign in with Google.';
  }
  return 'Could not complete Google sign-in right now. Please tap Retry or continue with Email or Guest Mode.';
}
