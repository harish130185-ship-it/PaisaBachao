/**
 * Unified Web/PWA + Android native file export helper.
 * - Sanitizes filenames against path traversal and illegal OS characters.
 * - Uses native Android SAF Save / FileProvider Share with real callback confirmation when running inside the APK.
 * - Uses Blob + <a download> on Web/PWA and returns honest success/error/cancelled outcomes.
 */

export type ExportAction = 'save' | 'share';

export interface FileExportResult {
  ok: boolean;
  cancelled?: boolean;
  method: 'android_save' | 'android_share' | 'web_download' | 'web_share';
  fileName: string;
  error?: string;
}

export interface AndroidFileBridge {
  saveOrShareFileBase64?: (
    requestId: string,
    fileName: string,
    mimeType: string,
    base64Data: string,
    action: string,
  ) => boolean;
  exportPdfFromReport?: (
    requestId: string,
    fileName: string,
    reportJson: string,
    action: string,
  ) => boolean;
  printHtmlDocument?: (jobName: string, html: string) => boolean;
  shareText?: (title: string, text: string) => boolean;
  copyText?: (label: string, text: string) => boolean;
}

export const ANDROID_FILE_RESULT_EVENT = 'paisabachao-android-file-result';

export function getAndroidFileBridge(): AndroidFileBridge | null {
  if (typeof window === 'undefined') return null;
  const candidate = (window as unknown as { PaisaBachaoAndroid?: AndroidFileBridge })
    .PaisaBachaoAndroid;
  if (!candidate) return null;
  return candidate;
}

export function sanitizeDownloadFileName(raw: string, fallbackExt = ''): string {
  const cleaned = raw
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\.{2,}/g, '.')
    .replace(/^\.+/, '')
    .trim();
  const base = cleaned.slice(0, 120) || 'paisabachao-export';
  if (fallbackExt && !base.toLowerCase().endsWith(fallbackExt.toLowerCase())) {
    return `${base}${fallbackExt}`;
  }
  return base;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export function textToUtf8Bytes(text: string, addUtf8Bom = false): Uint8Array {
  const content = addUtf8Bom && !text.startsWith('\uFEFF') ? `\uFEFF${text}` : text;
  return new TextEncoder().encode(content);
}

export function waitForAndroidFileResult(
  requestId: string,
  timeoutMs = 120_000,
): Promise<{ ok: boolean; cancelled?: boolean; error?: string }> {
  return new Promise((resolve) => {
    let done = false;
    const timer = window.setTimeout(() => {
      if (done) return;
      done = true;
      window.removeEventListener(ANDROID_FILE_RESULT_EVENT, onEvent as EventListener);
      resolve({ ok: false, error: 'Timed out waiting for file save/share result.' });
    }, timeoutMs);

    const onEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<{
        requestId?: string;
        ok?: boolean;
        cancelled?: boolean;
        error?: string;
      }>).detail;
      if (!detail || detail.requestId !== requestId || done) return;
      done = true;
      window.clearTimeout(timer);
      window.removeEventListener(ANDROID_FILE_RESULT_EVENT, onEvent as EventListener);
      resolve({
        ok: Boolean(detail.ok),
        cancelled: Boolean(detail.cancelled),
        error: detail.error,
      });
    };

    window.addEventListener(ANDROID_FILE_RESULT_EVENT, onEvent as EventListener);
  });
}

function makeRequestId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export async function exportBinaryFile(params: {
  fileName: string;
  mimeType: string;
  bytes: Uint8Array;
  action?: ExportAction;
}): Promise<FileExportResult> {
  const action = params.action ?? 'save';
  const safeName = sanitizeDownloadFileName(params.fileName);

  if (!params.bytes || params.bytes.byteLength === 0) {
    return {
      ok: false,
      method: 'web_download',
      fileName: safeName,
      error: 'Export file is empty.',
    };
  }

  const bridge = getAndroidFileBridge();
  if (bridge?.saveOrShareFileBase64) {
    try {
      const requestId = makeRequestId('file');
      const resultPromise = waitForAndroidFileResult(requestId);
      const started = bridge.saveOrShareFileBase64(
        requestId,
        safeName,
        params.mimeType,
        bytesToBase64(params.bytes),
        action,
      );
      if (!started) {
        return {
          ok: false,
          method: action === 'share' ? 'android_share' : 'android_save',
          fileName: safeName,
          error: 'Could not open Android save/share sheet.',
        };
      }
      const outcome = await resultPromise;
      return {
        ok: outcome.ok,
        cancelled: outcome.cancelled,
        method: action === 'share' ? 'android_share' : 'android_save',
        fileName: safeName,
        error: outcome.error,
      };
    } catch (err) {
      return {
        ok: false,
        method: action === 'share' ? 'android_share' : 'android_save',
        fileName: safeName,
        error: err instanceof Error ? err.message : 'Android file export failed.',
      };
    }
  }

  if (typeof document === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) {
    return {
      ok: false,
      method: 'web_download',
      fileName: safeName,
      error: 'File download is not supported in this environment.',
    };
  }

  // Web Share API with files (when explicitly requested as share)
  if (action === 'share' && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      const file = new File([params.bytes as BlobPart], safeName, { type: params.mimeType });
      if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
        await navigator.share({ title: safeName, files: [file] });
        return { ok: true, method: 'web_share', fileName: safeName };
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return { ok: false, cancelled: true, method: 'web_share', fileName: safeName };
      }
      // Fall through to standard download
    }
  }

  try {
    const blob = new Blob([params.bytes as BlobPart], { type: params.mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = safeName;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    return { ok: true, method: 'web_download', fileName: safeName };
  } catch (err) {
    return {
      ok: false,
      method: 'web_download',
      fileName: safeName,
      error: err instanceof Error ? err.message : 'Could not download file.',
    };
  }
}

export async function exportTextFile(params: {
  fileName: string;
  content: string;
  mimeType: string;
  action?: ExportAction;
  addUtf8Bom?: boolean;
}): Promise<FileExportResult> {
  const isCsv = /text\/csv/i.test(params.mimeType);
  const bytes = textToUtf8Bytes(params.content, params.addUtf8Bom ?? isCsv);
  return exportBinaryFile({
    fileName: params.fileName,
    mimeType: params.mimeType,
    bytes,
    action: params.action,
  });
}

export async function sharePlainText(params: {
  title: string;
  text: string;
}): Promise<{ ok: boolean; cancelled?: boolean; method: 'android_share' | 'web_share' | 'clipboard'; error?: string }> {
  const bridge = getAndroidFileBridge();
  if (bridge?.shareText) {
    try {
      const ok = Boolean(bridge.shareText(params.title, params.text));
      return ok
        ? { ok: true, method: 'android_share' }
        : { ok: false, method: 'android_share', error: 'Could not open Android share sheet.' };
    } catch (err) {
      return {
        ok: false,
        method: 'android_share',
        error: err instanceof Error ? err.message : 'Android share failed.',
      };
    }
  }

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({ title: params.title, text: params.text });
      return { ok: true, method: 'web_share' };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return { ok: false, cancelled: true, method: 'web_share' };
      }
      // Fall through to clipboard copy fallback
    }
  }

  const copied = await copyPlainText(params.text);
  return copied.ok
    ? { ok: true, method: 'clipboard' }
    : { ok: false, method: 'clipboard', error: copied.error };
}

export async function copyPlainText(
  text: string,
  label = 'PaisaBachao',
): Promise<{ ok: boolean; error?: string }> {
  if (!text) {
    return { ok: false, error: 'Nothing to copy.' };
  }

  const bridge = getAndroidFileBridge();
  if (typeof bridge?.copyText === 'function') {
    try {
      const copied = Boolean(bridge.copyText(label, text));
      return copied
        ? { ok: true }
        : { ok: false, error: 'Copy failed. Please select and copy manually.' };
    } catch {
      return { ok: false, error: 'Copy failed. Please select and copy manually.' };
    }
  }

  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return { ok: true };
    }
  } catch {
    // Fall through to execCommand fallback
  }

  if (typeof document !== 'undefined') {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      const copied = document.execCommand('copy');
      ta.remove();
      return copied ? { ok: true } : { ok: false, error: 'Copy failed. Please select and copy manually.' };
    } catch {
      return { ok: false, error: 'Copy failed. Please select and copy manually.' };
    }
  }

  return { ok: false, error: 'Clipboard is unavailable in this environment.' };
}
