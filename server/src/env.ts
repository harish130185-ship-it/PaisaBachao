import dotenv from 'dotenv';

dotenv.config();

const rawPublishable =
  process.env.SUPABASE_PUBLISHABLE_KEY ||
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  process.env.SUPABASE_ANON_KEY ||
  process.env.VITE_SUPABASE_ANON_KEY ||
  '';

const rawSecret =
  process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '';

export const env = {
  port: Number(process.env.PORT || 4000),
  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:5173',
  supabaseUrl: (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, ''),
  supabasePublishableKey: rawPublishable.trim(),
  supabaseSecretKey: rawSecret.trim(),
  frontendHasSecretKeyLeak:
    (process.env.VITE_SUPABASE_PUBLISHABLE_KEY || '').trim().startsWith('sb_secret_') ||
    (process.env.VITE_SUPABASE_ANON_KEY || '').trim().startsWith('sb_secret_') ||
    Boolean((process.env.VITE_SUPABASE_SECRET_KEY || '').trim()) ||
    Boolean((process.env.VITE_SUPABASE_SERVICE_ROLE_KEY || '').trim()),
  amazonCreatorsId: process.env.AMAZON_CREATORS_CREDENTIAL_ID || '',
  amazonCreatorsSecret: process.env.AMAZON_CREATORS_CREDENTIAL_SECRET || '',
  amazonAssociateTag: process.env.AMAZON_ASSOCIATE_TAG || '',
  cuelinksApiKey: process.env.CUELINKS_API_KEY || '',
  googleDriveClientId: (process.env.GOOGLE_DRIVE_CLIENT_ID || '').trim(),
  googleDriveClientSecret: (process.env.GOOGLE_DRIVE_CLIENT_SECRET || '').trim(),
  googleDriveRedirectUri: (process.env.GOOGLE_DRIVE_REDIRECT_URI || '').trim(),
  backupTokenEncryptionKey: (process.env.BACKUP_TOKEN_ENCRYPTION_KEY || '').trim(),
};

export const isGoogleDriveBackupConfigured = (): boolean =>
  Boolean(
    env.googleDriveClientId &&
      env.googleDriveClientSecret &&
      env.googleDriveRedirectUri &&
      env.backupTokenEncryptionKey.length >= 32,
  );

export const getSupabaseKeyFormat = (key: string): 'publishable' | 'legacy_jwt' | 'secret' | 'other' | 'none' => {
  if (!key) return 'none';
  if (key.startsWith('sb_publishable_')) return 'publishable';
  if (key.startsWith('sb_secret_')) return 'secret';
  if (key.startsWith('eyJ')) return 'legacy_jwt';
  return 'other';
};

export const isSupabaseServerConfigured = (): boolean =>
  Boolean(
    env.supabaseUrl &&
      env.supabasePublishableKey &&
      !env.supabasePublishableKey.startsWith('sb_secret_') &&
      !env.frontendHasSecretKeyLeak,
  );

export const isSupabaseAdminConfigured = (): boolean =>
  Boolean(env.supabaseUrl && env.supabaseSecretKey);
