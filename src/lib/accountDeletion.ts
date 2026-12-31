import { apiFetch } from './api';
import { getUiPrefsKey } from './offlineSync';
import { clearReviewDataForScope } from './reviewTransactionsStore';
import { clearAndroidPendingSuggestionsForScope } from './androidBridge';
import { clearDeviceNotificationState } from './deviceNotifications';
import { V2_GUEST_STORAGE_KEY } from './migrationV1';

export interface DeletionRequestInput {
  name: string;
  email: string;
  note?: string;
  confirmed: boolean;
  userId?: string | null;
}

export interface DeletionRequestValidation {
  ok: boolean;
  error?: string;
  sanitized?: {
    name: string;
    email: string;
    subject: string;
    message: string;
    userId: string | null;
  };
}

export interface SubmitDeletionRequestResult {
  ok: boolean;
  method?: 'api' | 'supabase_direct';
  storedInDatabase: boolean;
  error?: string;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateDeletionRequest(input: DeletionRequestInput): DeletionRequestValidation {
  const name = (input.name || '').trim().replace(/\s+/g, ' ').slice(0, 100);
  const email = (input.email || '').trim().toLowerCase().slice(0, 150);
  const note = (input.note || '').trim().slice(0, 1500);

  if (name.length < 2) {
    return { ok: false, error: 'Please enter your name (at least 2 characters).' };
  }
  if (!EMAIL_RE.test(email)) {
    return { ok: false, error: 'Please enter a valid registered email address.' };
  }
  if (!input.confirmed) {
    return {
      ok: false,
      error: 'Please confirm that you want to request permanent account and data deletion.',
    };
  }

  const lines = [
    'Request Type: Permanent Account & Data Deletion (Google Play public web request)',
    `Registered Email: ${email}`,
    'Requested Scope: Delete account, profile, financial records, lists, and saved bill images after ownership verification.',
  ];
  if (note) {
    lines.push(`Additional Details: ${note}`);
  }

  return {
    ok: true,
    sanitized: {
      name,
      email,
      subject: '[Account Deletion Request]',
      message: lines.join('\n').slice(0, 2500),
      userId: input.userId?.trim() || null,
    },
  };
}

export interface DeletionRequestDeps {
  postApi?: (body: {
    name: string;
    email: string;
    subject: string;
    message: string;
  }) => Promise<{ received?: boolean; storedInDatabase?: boolean; error?: string }>;
  insertSupabaseDirect?: (row: {
    user_id: string | null;
    name: string;
    email: string;
    subject: string;
    message: string;
  }) => Promise<{ error: { message: string } | null }>;
}

/**
 * Submits a public account deletion request to `public.contact_messages`.
 * Tries `POST /api/contact` first (Express deployment), and only if that endpoint is
 * unavailable (e.g. static SPA hosting without Express), falls back to direct Supabase
 * publishable-key insert allowed by RLS policy `contact_insert_any`.
 * Never reports success unless persistence actually succeeded.
 */
export async function submitAccountDeletionRequest(
  input: DeletionRequestInput,
  deps: DeletionRequestDeps = {},
): Promise<SubmitDeletionRequestResult> {
  const validated = validateDeletionRequest(input);
  if (!validated.ok || !validated.sanitized) {
    return { ok: false, storedInDatabase: false, error: validated.error || 'Invalid request.' };
  }

  const payload = validated.sanitized;
  const postApi =
    deps.postApi ??
    ((body) =>
      apiFetch<{ received?: boolean; storedInDatabase?: boolean; error?: string }>('/api/contact', {
        method: 'POST',
        body: JSON.stringify(body),
      }));

  let apiErrorMessage: string | null = null;
  try {
    const res = await postApi({
      name: payload.name,
      email: payload.email,
      subject: payload.subject,
      message: payload.message,
    });
    if (res?.storedInDatabase === true) {
      return { ok: true, method: 'api', storedInDatabase: true };
    }
    apiErrorMessage =
      'Database persistence is not currently configured for the deletion request API.';
  } catch (err) {
    apiErrorMessage = err instanceof Error ? err.message : 'Unable to reach request server.';
  }

  if (deps.insertSupabaseDirect) {
    try {
      const { error } = await deps.insertSupabaseDirect({
        user_id: payload.userId,
        name: payload.name,
        email: payload.email,
        subject: payload.subject,
        message: payload.message,
      });
      if (!error) {
        return { ok: true, method: 'supabase_direct', storedInDatabase: true };
      }
      return {
        ok: false,
        storedInDatabase: false,
        error: `Could not record deletion request (${error.message}). Please try again later or use Contact Us.`,
      };
    } catch (err) {
      return {
        ok: false,
        storedInDatabase: false,
        error:
          err instanceof Error
            ? `Could not record deletion request (${err.message}).`
            : 'Could not record deletion request.',
      };
    }
  }

  return {
    ok: false,
    storedInDatabase: false,
    error:
      apiErrorMessage ||
      'Unable to record your deletion request right now. Please sign in to delete instantly from Settings, or try again later.',
  };
}

/**
 * Clears all local Guest Mode state on this device (data, UI prefs, review drafts,
 * approved ref hashes, delivered notification keys, and Android native pending drafts)
 * without touching any signed-in user keys.
 */
export function clearGuestLocalData(
  storage: Storage | null = typeof localStorage !== 'undefined' ? localStorage : null,
): void {
  if (storage) {
    try {
      storage.removeItem(V2_GUEST_STORAGE_KEY);
      storage.removeItem(getUiPrefsKey('guest'));
      clearReviewDataForScope('guest', storage);
    } catch {
      // ignore storage errors
    }
  }
  clearAndroidPendingSuggestionsForScope('guest');
  clearDeviceNotificationState('guest', storage ?? undefined);
}
