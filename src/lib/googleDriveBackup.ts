/**
 * Official Google Drive API v3 client using minimum scope (`drive.file`).
 * Automatically creates visible folders:
 *   My Drive/PaisaBachao/Backups/{Daily,Weekly,Monthly,Manual}
 * Always verifies uploaded file metadata before reporting success.
 */

export const GOOGLE_DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';

export type DriveBucket = 'daily' | 'weekly' | 'monthly' | 'manual';

const BUCKET_FOLDER_NAMES: Record<DriveBucket, string> = {
  daily: 'Daily',
  weekly: 'Weekly',
  monthly: 'Monthly',
  manual: 'Manual',
};

export interface DriveBackupFile {
  id: string;
  name: string;
  size: number;
  createdTime: string;
  appProperties?: Record<string, string>;
}

async function driveJson<T>(url: string, accessToken: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    if (res.status === 401) throw new Error('Google Drive session expired. Please reconnect.');
    if (res.status === 403 && /storageQuotaExceeded/i.test(txt)) {
      throw new Error('Google Drive storage is full.');
    }
    if (res.status === 403) {
      throw new Error('Google Drive permission was denied or revoked. Please reconnect.');
    }
    throw new Error(`Google Drive error (${res.status}): ${txt.slice(0, 160) || res.statusText}`);
  }
  if (res.status === 204) return undefined as unknown as T;
  return (await res.json()) as T;
}

async function findOrCreateFolder(
  accessToken: string,
  name: string,
  parentId?: string,
): Promise<string> {
  const clauses = [
    `mimeType = 'application/vnd.google-apps.folder'`,
    `name = '${name.replace(/'/g, "\\'")}'`,
    `trashed = false`,
  ];
  if (parentId) clauses.push(`'${parentId}' in parents`);
  const q = encodeURIComponent(clauses.join(' and '));
  const list = await driveJson<{ files?: Array<{ id: string }> }>(
    `${DRIVE_API}/files?q=${q}&fields=files(id,name)&pageSize=5`,
    accessToken,
  );
  if (list.files && list.files.length > 0 && list.files[0]?.id) {
    return list.files[0].id;
  }
  const created = await driveJson<{ id: string }>(
    `${DRIVE_API}/files?fields=id`,
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name,
        mimeType: 'application/vnd.google-apps.folder',
        ...(parentId ? { parents: [parentId] } : {}),
      }),
    },
  );
  return created.id;
}

export async function ensurePaisaBachaoBackupFolders(
  accessToken: string,
): Promise<Record<DriveBucket, string>> {
  const rootId = await findOrCreateFolder(accessToken, 'PaisaBachao');
  const backupsId = await findOrCreateFolder(accessToken, 'Backups', rootId);
  const [daily, weekly, monthly, manual] = await Promise.all([
    findOrCreateFolder(accessToken, BUCKET_FOLDER_NAMES.daily, backupsId),
    findOrCreateFolder(accessToken, BUCKET_FOLDER_NAMES.weekly, backupsId),
    findOrCreateFolder(accessToken, BUCKET_FOLDER_NAMES.monthly, backupsId),
    findOrCreateFolder(accessToken, BUCKET_FOLDER_NAMES.manual, backupsId),
  ]);
  return { daily, weekly, monthly, manual };
}

export async function uploadAndVerifyDriveBackup(params: {
  accessToken: string;
  bucket: DriveBucket;
  fileName: string;
  content: string;
  checksumSha256: string;
}): Promise<DriveBackupFile> {
  const folders = await ensurePaisaBachaoBackupFolders(params.accessToken);
  const parentId = folders[params.bucket];
  const boundary = `pb_boundary_${Date.now()}`;
  const metadata = {
    name: params.fileName,
    parents: [parentId],
    mimeType: 'application/json',
    appProperties: {
      pbApp: 'paisabachao',
      pbBucket: params.bucket,
      pbChecksum: params.checksumSha256.slice(0, 32),
    },
  };
  const body =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: application/json\r\n\r\n` +
    `${params.content}\r\n` +
    `--${boundary}--`;

  const uploaded = await driveJson<{ id: string }>(
    `${DRIVE_UPLOAD_API}/files?uploadType=multipart&fields=id`,
    params.accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
      body,
    },
  );

  // Mandatory verification read-back before declaring success
  const verified = await driveJson<{
    id: string;
    name: string;
    size?: string;
    createdTime?: string;
    appProperties?: Record<string, string>;
  }>(
    `${DRIVE_API}/files/${encodeURIComponent(uploaded.id)}?fields=id,name,size,createdTime,appProperties`,
    params.accessToken,
  );
  const sizeNum = Number(verified.size || 0);
  if (!verified.id || sizeNum <= 0) {
    throw new Error('Backup upload could not be verified on Google Drive.');
  }
  return {
    id: verified.id,
    name: verified.name,
    size: sizeNum,
    createdTime: verified.createdTime || new Date().toISOString(),
    appProperties: verified.appProperties,
  };
}

export async function listDriveBackups(accessToken: string): Promise<DriveBackupFile[]> {
  const q = encodeURIComponent(
    `appProperties has { key='pbApp' and value='paisabachao' } and trashed = false`,
  );
  const res = await driveJson<{
    files?: Array<{
      id: string;
      name: string;
      size?: string;
      createdTime?: string;
      appProperties?: Record<string, string>;
    }>;
  }>(
    `${DRIVE_API}/files?q=${q}&orderBy=createdTime desc&pageSize=50&fields=files(id,name,size,createdTime,appProperties)`,
    accessToken,
  );
  return (res.files ?? []).map((f) => ({
    id: f.id,
    name: f.name,
    size: Number(f.size || 0),
    createdTime: f.createdTime || '',
    appProperties: f.appProperties,
  }));
}

export async function downloadDriveBackup(
  accessToken: string,
  fileId: string,
): Promise<string> {
  const res = await fetch(`${DRIVE_API}/files/${encodeURIComponent(fileId)}?alt=media`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    throw new Error(`Could not download backup from Google Drive (${res.status}).`);
  }
  return await res.text();
}

export async function deleteDriveBackup(accessToken: string, fileId: string): Promise<void> {
  await driveJson<void>(`${DRIVE_API}/files/${encodeURIComponent(fileId)}`, accessToken, {
    method: 'DELETE',
  });
}
