/**
 * Cross-device authenticated backup encryption for PaisaBachao (.pbbackup).
 * Uses Web Crypto API: PBKDF2-SHA256 (210,000 iterations) + AES-256-GCM + SHA-256 integrity digest.
 * Zero device-local-only keys: recovery works on any device with the user's recovery passphrase.
 */

export const PB_BACKUP_FORMAT = 'paisabachao-encrypted-backup';
export const PB_BACKUP_SCHEMA_VERSION = 1;
export const PB_BACKUP_ITERATIONS = 210_000;

export interface EncryptedBackupEnvelope {
  format: typeof PB_BACKUP_FORMAT;
  schemaVersion: number;
  cipher: 'AES-256-GCM';
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  saltB64: string;
  ivB64: string;
  checksumSha256: string;
  ciphertextB64: string;
  createdAt: string;
  recordCounts: Record<string, number>;
  backupScope: 'server_synced' | 'device_local';
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function toHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function sha256Hex(text: string): Promise<string> {
  const data = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return toHex(digest);
}

async function deriveAesKey(
  passphrase: string,
  salt: Uint8Array,
  iterations: number,
): Promise<CryptoKey> {
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function encryptBackupPayload(params: {
  plaintextJson: string;
  passphrase: string;
  recordCounts: Record<string, number>;
  backupScope: 'server_synced' | 'device_local';
  createdAt?: string;
}): Promise<EncryptedBackupEnvelope> {
  const pass = params.passphrase.trim();
  if (pass.length < 8) {
    throw new Error('Recovery passphrase must be at least 8 characters.');
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const checksumSha256 = await sha256Hex(params.plaintextJson);
  const key = await deriveAesKey(pass, salt, PB_BACKUP_ITERATIONS);
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    new TextEncoder().encode(params.plaintextJson),
  );
  return {
    format: PB_BACKUP_FORMAT,
    schemaVersion: PB_BACKUP_SCHEMA_VERSION,
    cipher: 'AES-256-GCM',
    kdf: 'PBKDF2-SHA256',
    iterations: PB_BACKUP_ITERATIONS,
    saltB64: bytesToBase64(salt),
    ivB64: bytesToBase64(iv),
    checksumSha256,
    ciphertextB64: bytesToBase64(new Uint8Array(ciphertext)),
    createdAt: params.createdAt || new Date().toISOString(),
    recordCounts: params.recordCounts,
    backupScope: params.backupScope,
  };
}

export async function decryptBackupEnvelope(
  envelopeJson: string,
  passphrase: string,
): Promise<{ plaintextJson: string; envelope: EncryptedBackupEnvelope }> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(envelopeJson);
  } catch {
    throw new Error('Backup file is corrupted or not valid JSON.');
  }
  const env = parsed as Partial<EncryptedBackupEnvelope>;
  if (
    !env ||
    env.format !== PB_BACKUP_FORMAT ||
    env.cipher !== 'AES-256-GCM' ||
    !env.saltB64 ||
    !env.ivB64 ||
    !env.ciphertextB64 ||
    !env.checksumSha256
  ) {
    throw new Error('Unrecognized or corrupted PaisaBachao encrypted backup file.');
  }
  if (!passphrase.trim()) {
    throw new Error('Enter your recovery passphrase to decrypt this backup.');
  }

  let salt: Uint8Array;
  let iv: Uint8Array;
  let ciphertext: Uint8Array;
  try {
    salt = base64ToBytes(env.saltB64);
    iv = base64ToBytes(env.ivB64);
    ciphertext = base64ToBytes(env.ciphertextB64);
  } catch {
    throw new Error('Backup file encoding is corrupted.');
  }

  const iterations =
    typeof env.iterations === 'number' && env.iterations >= 100_000
      ? env.iterations
      : PB_BACKUP_ITERATIONS;

  const key = await deriveAesKey(passphrase.trim(), salt, iterations);
  let plainBuf: ArrayBuffer;
  try {
    plainBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      key,
      ciphertext as BufferSource,
    );
  } catch {
    throw new Error('Wrong recovery passphrase or corrupted backup data.');
  }

  const plaintextJson = new TextDecoder().decode(plainBuf);
  const actualChecksum = await sha256Hex(plaintextJson);
  if (actualChecksum !== env.checksumSha256) {
    throw new Error('Backup integrity checksum failed — file may have been tampered with.');
  }

  return { plaintextJson, envelope: env as EncryptedBackupEnvelope };
}
