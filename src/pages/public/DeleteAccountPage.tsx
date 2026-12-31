import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Mail, ShieldCheck, Trash2 } from 'lucide-react';
import { PublicLayout } from '@/components/layout/PublicLayout';
import { useAuth } from '@/context/AuthContext';
import { useBranding } from '@/context/BrandingContext';
import { submitAccountDeletionRequest } from '@/lib/accountDeletion';
import { supabase } from '@/lib/supabase';

export const DeleteAccountPage: React.FC = () => {
  const { user } = useAuth();
  const { brand } = useBranding();
  const supportEmail =
    ((import.meta.env.VITE_SUPPORT_EMAIL as string | undefined) || brand.supportEmail || '').trim();

  const [name, setName] = useState('');
  const [email, setEmail] = useState(user?.email ?? '');
  const [note, setNote] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [status, setStatus] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setStatus(null);
    try {
      const sb = supabase;
      const result = await submitAccountDeletionRequest(
        {
          name,
          email,
          note,
          confirmed,
          userId: user?.id ?? null,
        },
        {
          insertSupabaseDirect: sb
            ? async (row) => {
                const { error } = await sb.from('contact_messages').insert(row);
                return { error: error ? { message: error.message } : null };
              }
            : undefined,
        },
      );

      if (result.ok && result.storedInDatabase) {
        setStatus({
          type: 'ok',
          text: 'Your account deletion request has been recorded. We will verify ownership using your registered email before permanently removing your account and associated cloud data.',
        });
        setName('');
        setEmail(user?.email ?? '');
        setNote('');
        setConfirmed(false);
      } else {
        setStatus({
          type: 'err',
          text:
            result.error ||
            'Could not submit your request right now. Please sign in and use Settings → Delete My Account for instant deletion.',
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <PublicLayout>
      <div className="mx-auto max-w-3xl px-4 py-12 sm:px-6 space-y-6">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-2 rounded-full border border-red-200 bg-red-50 px-3 py-1 text-xs font-bold text-[#C2413B] dark:border-red-900 dark:bg-red-950/50 dark:text-red-200">
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            Account &amp; Data Deletion
          </div>
          <h1 className="text-3xl font-bold tracking-tight">Delete Your {brand.displayName} Account</h1>
          <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            You can permanently delete your {brand.displayName} account and associated personal data either immediately inside the app or by submitting a verified deletion request below without signing in.
          </p>
        </div>

        {/* Option 1: Instant in-app deletion */}
        <section className="pb-card p-6 space-y-3" aria-labelledby="in-app-delete-heading">
          <div className="flex items-start gap-3">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#087F5B]" aria-hidden="true" />
            <div className="space-y-2">
              <h2 id="in-app-delete-heading" className="text-lg font-bold">
                Option 1: Instant In-App Deletion (Recommended)
              </h2>
              <ol className="list-decimal pl-5 space-y-1 text-sm text-slate-700 dark:text-slate-300">
                <li>Open {brand.displayName} (Android app or web app) and sign in to your account.</li>
                <li>
                  Go to <strong>Settings</strong> → <strong>Delete Account Permanently</strong>.
                </li>
                <li>
                  Tap <strong>Delete My Account</strong> and confirm. Export a JSON/CSV backup first if you want a copy.
                </li>
                <li>
                  If you only used <strong>Guest Mode</strong>, tap <strong>Reset Guest Data</strong> in Settings (or clear app storage / uninstall the app).
                </li>
              </ol>
              <div className="pt-1 flex flex-wrap gap-2.5">
                {user ? (
                  <Link to="/app/settings" className="pb-btn-primary text-sm">
                    Open Settings to Delete Now
                  </Link>
                ) : (
                  <Link to="/login" className="pb-btn-secondary text-sm">
                    Sign In for Instant Deletion
                  </Link>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Option 2: Public web request form */}
        <section className="pb-card p-6 space-y-4" aria-labelledby="web-delete-form-heading">
          <div className="space-y-1">
            <h2 id="web-delete-form-heading" className="text-lg font-bold">
              Option 2: Request Deletion Without Signing In
            </h2>
            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              Submit your registered email address below. Requests are recorded in our monitored support queue (<code>contact_messages</code>) with subject <code>[Account Deletion Request]</code>. To protect your account from unauthorized deletion, ownership is verified before deleting data.
            </p>
            {supportEmail ? (
              <p className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400 pt-1">
                <Mail className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Direct email:{' '}
                <a
                  href={`mailto:${supportEmail}?subject=${encodeURIComponent('[Account Deletion Request] PaisaBachao')}`}
                  className="font-semibold text-[#087F5B] hover:underline"
                >
                  {supportEmail}
                </a>
              </p>
            ) : null}
          </div>

          <form onSubmit={handleSubmit} className="space-y-4" noValidate={false}>
            {status ? (
              <div
                role={status.type === 'err' ? 'alert' : 'status'}
                className={`flex items-start gap-2.5 rounded-xl border p-3.5 text-sm ${
                  status.type === 'ok'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-100'
                    : 'border-red-200 bg-red-50 text-red-900 dark:border-red-800 dark:bg-red-950 dark:text-red-100'
                }`}
              >
                {status.type === 'ok' ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                ) : (
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                )}
                <span>{status.text}</span>
              </div>
            ) : null}

            <div>
              <label htmlFor="delete-req-name" className="mb-1 block text-sm font-medium">
                Full Name
              </label>
              <input
                id="delete-req-name"
                type="text"
                required
                minLength={2}
                maxLength={100}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="pb-input"
                placeholder="e.g. Rajesh Sharma"
              />
            </div>

            <div>
              <label htmlFor="delete-req-email" className="mb-1 block text-sm font-medium">
                Registered Account Email
              </label>
              <input
                id="delete-req-email"
                type="email"
                required
                maxLength={150}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="pb-input"
                placeholder="you@example.com"
              />
            </div>

            <div>
              <label htmlFor="delete-req-note" className="mb-1 block text-sm font-medium">
                Additional Details (Optional)
              </label>
              <textarea
                id="delete-req-note"
                rows={3}
                maxLength={1500}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className="pb-input"
                placeholder="Optional: tell us if you used Google Sign-In or email/password, or request deletion of specific data only."
              />
            </div>

            <label className="flex min-h-[44px] items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs leading-relaxed text-slate-700 dark:border-slate-700 dark:bg-slate-900/50 dark:text-slate-300">
              <input
                type="checkbox"
                required
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[#C2413B]"
              />
              <span>
                I understand that account deletion is permanent and removes my account, profile, expenses, incomes, budgets, goals, bills, lists, Udhar ledger, and saved bill images once verified.
              </span>
            </label>

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#C2413B] px-4 py-2.5 text-sm font-bold text-white hover:bg-red-700 disabled:opacity-60"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              {submitting ? 'Submitting Request...' : 'Submit Account Deletion Request'}
            </button>
          </form>
        </section>

        {/* Data deleted vs retained */}
        <section className="pb-card p-6 space-y-3 text-sm text-slate-700 dark:text-slate-300">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            What Gets Deleted &amp; Retention Details
          </h2>
          <ul className="list-disc pl-5 space-y-1.5">
            <li>
              <strong>Permanently deleted:</strong> Your Supabase Auth login (<code>auth.users</code>), profile &amp; preferences, expenses, incomes, savings goals, finance accounts, informal Udhar ledger, recurring rules, bill reminders &amp; history, shopping lists/items/price quotes/history/saved comparisons, wishlist, personal recharge plans &amp; offers, backup connection/token/log records, personal memberships, authenticated contact messages tied to your user ID, and all saved bill images under <code>bill-uploads/&lt;your-user-id&gt;/</code>.
            </li>
            <li>
              <strong>Device-local data:</strong> Cached account data, pending payment review drafts, local reminder schedules, and posted notifications on the current device are cleared immediately upon deletion or sign-out. On other devices, clear app data or uninstall the app.
            </li>
            <li>
              <strong>Data retained / handled separately:</strong> Unauthenticated web deletion requests submitted through this form do not link to a signed-in <code>user_id</code> and are retained in <code>contact_messages</code> only until manually processed and purged after completion. Shared family/company records authored by others remain owned by their respective groups.
            </li>
            <li>
              <strong>Processing timeline:</strong> In-app deletion executes immediately. Web requests submitted without signing in are processed after email ownership verification.
            </li>
          </ul>
          <p className="pt-2 text-xs text-slate-600 dark:text-slate-400">
            Also see our{' '}
            <Link to="/privacy" className="font-semibold text-[#087F5B] hover:underline">
              Privacy Policy
            </Link>{' '}
            and{' '}
            <Link to="/contact" className="font-semibold text-[#087F5B] hover:underline">
              Contact Us
            </Link>
            .
          </p>
        </section>
      </div>
    </PublicLayout>
  );
};
