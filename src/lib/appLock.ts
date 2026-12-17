/**
 * Optional local App PIN Lock (salted SHA-256 hash — NEVER stores plaintext PIN).
 * Honestly notes that biometric unlock depends on platform/native WebAuthn capability;
 * never simulates fake biometrics.
 */

const APP_LOCK_KEY = 'paisabachao-v4-app-lock';

export interface AppLockConfig {
  enabled: boolean;
  saltHex: string;
  pinHashHex: string;
  autoLockMinutes: number; // 0 = immediate on background/reload
}

function randomSaltHex(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function hashPinWithSalt(pin: string, saltHex: string): Promise<string> {
  const data = new TextEncoder().encode(`${saltHex}:paisabachao:${pin}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function loadAppLockConfig(storage: Pick<Storage, 'getItem'> | null = typeof window !== 'undefined' ? window.localStorage : null): AppLockConfig | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(APP_LOCK_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AppLockConfig>;
    if (!parsed || !parsed.enabled || !parsed.saltHex || !parsed.pinHashHex) return null;
    return {
      enabled: true,
      saltHex: parsed.saltHex,
      pinHashHex: parsed.pinHashHex,
      autoLockMinutes: typeof parsed.autoLockMinutes === 'number' ? parsed.autoLockMinutes : 2,
    };
  } catch {
    return null;
  }
}

export async function enableAppPinLock(
  pin: string,
  autoLockMinutes = 2,
  storage: Pick<Storage, 'setItem'> | null = typeof window !== 'undefined' ? window.localStorage : null,
): Promise<AppLockConfig> {
  if (!/^\d{4,6}$/.test(pin)) {
    throw new Error('PIN must be 4 to 6 digits.');
  }
  const saltHex = randomSaltHex();
  const pinHashHex = await hashPinWithSalt(pin, saltHex);
  const cfg: AppLockConfig = {
    enabled: true,
    saltHex,
    pinHashHex,
    autoLockMinutes: Math.max(0, Math.min(60, autoLockMinutes)),
  };
  storage?.setItem(APP_LOCK_KEY, JSON.stringify(cfg));
  return cfg;
}

export function disableAppPinLock(
  storage: Pick<Storage, 'removeItem'> | null = typeof window !== 'undefined' ? window.localStorage : null,
): void {
  storage?.removeItem(APP_LOCK_KEY);
}

export async function verifyAppPin(pin: string, cfg: AppLockConfig): Promise<boolean> {
  const actual = await hashPinWithSalt(pin, cfg.saltHex);
  return actual === cfg.pinHashHex;
}

export function isBiometricPlatformAvailable(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.PublicKeyCredential !== 'undefined'
  );
}
