import crypto from 'node:crypto';
import { Router } from 'express';
import { createClient } from '@supabase/supabase-js';
import { env, isGoogleDriveBackupConfigured, isSupabaseAdminConfigured } from '../env.js';
import { requireSupabaseAuth, type AuthenticatedRequest } from '../middleware/auth.js';

export const backupRouter = Router();

const GOOGLE_DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file openid email';

function deriveServerKey(): Buffer {
  return crypto.createHash('sha256').update(env.backupTokenEncryptionKey).digest();
}

function encryptSecret(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const key = deriveServerKey();
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64')}.${tag.toString('base64')}.${encrypted.toString('base64')}`;
}

function decryptSecret(encoded: string): string {
  const [ivB64, tagB64, dataB64] = encoded.split('.');
  if (!ivB64 || !tagB64 || !dataB64) throw new Error('Invalid encrypted token format.');
  const key = deriveServerKey();
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  return Buffer.concat([
    decipher.update(Buffer.from(dataB64, 'base64')),
    decipher.final(),
  ]).toString('utf8');
}

function getAdminClient() {
  return createClient(env.supabaseUrl, env.supabaseSecretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

backupRouter.get('/status', (_req, res) => {
  res.json({
    configured: isGoogleDriveBackupConfigured(),
    scope: 'https://www.googleapis.com/auth/drive.file',
    message: isGoogleDriveBackupConfigured()
      ? 'Google Drive backup OAuth is configured on the server.'
      : 'Google Drive OAuth server credentials are not configured yet. Offline encrypted .pbbackup export/restore remains available.',
  });
});

backupRouter.get('/oauth-url', requireSupabaseAuth, (req: AuthenticatedRequest, res) => {
  if (!isGoogleDriveBackupConfigured()) {
    res.status(503).json({
      error:
        'Google Drive backup requires GOOGLE_DRIVE_CLIENT_ID, GOOGLE_DRIVE_CLIENT_SECRET, GOOGLE_DRIVE_REDIRECT_URI, and BACKUP_TOKEN_ENCRYPTION_KEY (32+ chars) on the server.',
    });
    return;
  }
  const user = req.authUser!;
  const statePayload = JSON.stringify({
    uid: user.id,
    nonce: crypto.randomBytes(12).toString('hex'),
    ts: Date.now(),
  });
  const sig = crypto
    .createHmac('sha256', deriveServerKey())
    .update(statePayload)
    .digest('hex');
  const state = Buffer.from(JSON.stringify({ p: statePayload, s: sig })).toString('base64url');

  const params = new URLSearchParams({
    client_id: env.googleDriveClientId,
    redirect_uri: env.googleDriveRedirectUri,
    response_type: 'code',
    access_type: 'offline',
    prompt: 'consent',
    scope: GOOGLE_DRIVE_SCOPE,
    state,
  });
  res.json({ url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}` });
});

backupRouter.post('/exchange-code', requireSupabaseAuth, async (req: AuthenticatedRequest, res) => {
  if (!isGoogleDriveBackupConfigured() || !isSupabaseAdminConfigured()) {
    res.status(503).json({
      error: 'Google Drive server OAuth or Supabase admin key is not configured.',
    });
    return;
  }

  const user = req.authUser!;
  const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
  const state = typeof req.body?.state === 'string' ? req.body.state.trim() : '';
  if (!code || !state) {
    res.status(400).json({ error: 'Missing OAuth code or state.' });
    return;
  }

  try {
    const decoded = JSON.parse(Buffer.from(state, 'base64url').toString('utf8')) as {
      p?: string;
      s?: string;
    };
    if (!decoded.p || !decoded.s) {
      res.status(400).json({ error: 'Invalid OAuth state.' });
      return;
    }
    const expectedSig = crypto
      .createHmac('sha256', deriveServerKey())
      .update(decoded.p)
      .digest('hex');
    if (decoded.s !== expectedSig) {
      res.status(403).json({ error: 'OAuth state signature verification failed.' });
      return;
    }
    const stateObj = JSON.parse(decoded.p) as { uid?: string; ts?: number };
    if (stateObj.uid !== user.id || !stateObj.ts || Date.now() - stateObj.ts > 15 * 60_000) {
      res.status(403).json({ error: 'OAuth state expired or does not match active user.' });
      return;
    }

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: env.googleDriveClientId,
        client_secret: env.googleDriveClientSecret,
        redirect_uri: env.googleDriveRedirectUri,
        grant_type: 'authorization_code',
      }),
    });
    const tokenJson = (await tokenRes.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      error_description?: string;
    };
    if (!tokenRes.ok || !tokenJson.access_token) {
      res.status(502).json({
        error: tokenJson.error_description || 'Google token exchange failed.',
      });
      return;
    }

    let googleEmail: string | null = null;
    try {
      const uiRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${tokenJson.access_token}` },
      });
      if (uiRes.ok) {
        const ui = (await uiRes.json()) as { email?: string };
        googleEmail = ui.email ?? null;
      }
    } catch {
      // ignore optional email fetch failure
    }

    const admin = getAdminClient();
    if (tokenJson.refresh_token) {
      await admin.from('backup_oauth_tokens').upsert({
        user_id: user.id,
        encrypted_refresh_token: encryptSecret(tokenJson.refresh_token),
        updated_at: new Date().toISOString(),
      });
    }
    await admin.from('backup_connections').upsert({
      user_id: user.id,
      google_email: googleEmail,
      scope: 'https://www.googleapis.com/auth/drive.file',
      updated_at: new Date().toISOString(),
    });

    res.json({
      connected: true,
      googleEmail,
      accessToken: tokenJson.access_token,
      expiresIn: tokenJson.expires_in ?? 3600,
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'OAuth exchange error.' });
  }
});

backupRouter.post('/access-token', requireSupabaseAuth, async (req: AuthenticatedRequest, res) => {
  if (!isGoogleDriveBackupConfigured() || !isSupabaseAdminConfigured()) {
    res.status(503).json({ error: 'Google Drive server backup is not configured.' });
    return;
  }
  const user = req.authUser!;
  const admin = getAdminClient();
  const { data: row, error } = await admin
    .from('backup_oauth_tokens')
    .select('encrypted_refresh_token')
    .eq('user_id', user.id)
    .maybeSingle();
  if (error || !row?.encrypted_refresh_token) {
    res.status(404).json({ error: 'Google Drive is not connected for this account.' });
    return;
  }
  try {
    const refreshToken = decryptSecret(row.encrypted_refresh_token);
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        refresh_token: refreshToken,
        client_id: env.googleDriveClientId,
        client_secret: env.googleDriveClientSecret,
        grant_type: 'refresh_token',
      }),
    });
    const tokenJson = (await tokenRes.json()) as {
      access_token?: string;
      expires_in?: number;
      error_description?: string;
    };
    if (!tokenRes.ok || !tokenJson.access_token) {
      res.status(401).json({
        error: tokenJson.error_description || 'Google Drive access expired or was revoked.',
      });
      return;
    }
    res.json({ accessToken: tokenJson.access_token, expiresIn: tokenJson.expires_in ?? 3600 });
  } catch {
    res.status(500).json({ error: 'Could not refresh Google Drive token.' });
  }
});

backupRouter.delete('/disconnect', requireSupabaseAuth, async (req: AuthenticatedRequest, res) => {
  if (!isSupabaseAdminConfigured()) {
    res.status(503).json({ error: 'Server admin credentials are not configured.' });
    return;
  }
  const user = req.authUser!;
  const admin = getAdminClient();
  const { data: row } = await admin
    .from('backup_oauth_tokens')
    .select('encrypted_refresh_token')
    .eq('user_id', user.id)
    .maybeSingle();

  if (row?.encrypted_refresh_token && env.backupTokenEncryptionKey.length >= 32) {
    try {
      const token = decryptSecret(row.encrypted_refresh_token);
      await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, {
        method: 'POST',
      });
    } catch {
      // Best-effort revocation; still purge local token row
    }
  }

  await admin.from('backup_oauth_tokens').delete().eq('user_id', user.id);
  await admin.from('backup_connections').delete().eq('user_id', user.id);
  res.json({ disconnected: true });
});
