import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { PublicLayout } from '@/components/layout/PublicLayout';
import { useBranding } from '@/context/BrandingContext';
import { apiFetch } from '@/lib/api';

export const AboutPage: React.FC = () => (
  <PublicLayout>
    <div className="mx-auto max-w-4xl px-4 py-14 sm:px-6 space-y-6">
      <h1 className="text-3xl font-bold tracking-tight">About PaisaBachao</h1>
      <p className="text-lg text-slate-600 dark:text-slate-300">
        <strong>PaisaBachao (Har Kharch Mein Bachat)</strong> was built to give Indian households one calm, truthful, easy-to-read workspace to track everyday spending, organize family ration lists, and compare total checkout costs across online platforms and neighbourhood kirana shops.
      </p>
      <div className="grid gap-5 md:grid-cols-2">
        <div className="pb-card p-6 space-y-2">
          <h2 className="text-lg font-bold">No Fake Prices or Dark Patterns</h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            We never invent live retailer prices or simulate automatic price alerts. Data sources and last-checked timestamps are displayed openly, and live provider integrations only activate through authorized APIs.
          </p>
        </div>
        <div className="pb-card p-6 space-y-2">
          <h2 className="text-lg font-bold">Built for Every Family Member</h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            With English, हिंदी, and Hinglish labels, large readable text options, and private personal expense controls alongside shared household lists, PaisaBachao works smoothly for both young earners and senior citizens.
          </p>
        </div>
      </div>
    </div>
  </PublicLayout>
);

export const ContactPage: React.FC = () => {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [status, setStatus] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setStatus(null);
    try {
      const res = await apiFetch<{ message: string }>('/api/contact', {
        method: 'POST',
        body: JSON.stringify({ name, email, subject, message }),
      });
      setStatus({ type: 'ok', text: res.message });
      setName('');
      setEmail('');
      setSubject('');
      setMessage('');
    } catch (err) {
      setStatus({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to send message right now.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <PublicLayout>
      <div className="mx-auto max-w-2xl px-4 py-14 sm:px-6 space-y-6">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Contact Us</h1>
          <p className="mt-2 text-slate-600 dark:text-slate-400">
            Questions, feedback, or authorized affiliate/provider partnership inquiries? Send us a note below.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="pb-card p-6 space-y-4">
          {status ? (
            <div
              className={`rounded-xl border p-3.5 text-sm ${
                status.type === 'ok'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-100'
                  : 'border-red-200 bg-red-50 text-red-900 dark:border-red-800 dark:bg-red-950 dark:text-red-100'
              }`}
            >
              {status.text}
            </div>
          ) : null}

          <div>
            <label className="mb-1 block text-sm font-medium">Your Name</label>
            <input
              type="text"
              required
              minLength={2}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="pb-input"
              placeholder="e.g. Rajesh Sharma"
            />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium">Email Address</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="pb-input"
              placeholder="you@example.com"
            />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium">Subject</label>
            <input
              type="text"
              required
              minLength={3}
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className="pb-input"
              placeholder="Feedback or support request"
            />
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium">Message</label>
            <textarea
              required
              minLength={10}
              rows={5}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="pb-input"
              placeholder="Tell us how we can help..."
            />
          </div>
          <button type="submit" disabled={submitting} className="pb-btn-primary w-full">
            {submitting ? 'Sending...' : 'Send Message'}
          </button>
        </form>
      </div>
    </PublicLayout>
  );
};

export const PrivacyPage: React.FC = () => {
  const { brand } = useBranding();
  const supportEmail =
    ((import.meta.env.VITE_SUPPORT_EMAIL as string | undefined) || brand.supportEmail || '').trim();

  return (
    <PublicLayout>
      <div className="mx-auto max-w-4xl px-4 py-14 sm:px-6 space-y-5">
        <div className="space-y-1">
          <h1 className="text-3xl font-bold tracking-tight">Privacy Policy</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Last updated: December 31, 2026 • App &amp; Data Controller: {brand.companyName}
          </p>
        </div>
        <div className="pb-card p-6 space-y-4 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
          <p>
            <strong>Data Collected &amp; Minimization:</strong> PaisaBachao collects only what is needed to run your personal budgeting and comparison workspace: optional account identity (name, email, auth ID, optional avatar URL), profile preferences (language, currency, timezone, optional city/6-digit PIN code, monthly budget, accessibility/notification settings), financial entries you choose to record (expenses, incomes, savings goals, finance accounts, informal Udhar ledger entries, recurring rules, bill reminders and payment history), shopping &amp; comparison records (lists, items, price quotes, price history, saved comparisons, wishlist, recharge plans, offers), optional family group/company membership records, optional contact/deletion inquiries, and opt-in saved bill images. We do not ask for Aadhaar, PAN, bank account numbers, or card PINs. We do not include ads, tracking pixels, or third-party analytics/crash SDKs, and we never sell user data.
          </p>
          <p>
            <strong>Local vs Cloud Storage &amp; Security:</strong> In Guest Mode, records remain exclusively in your device&apos;s LocalStorage. When you sign into a Supabase account, data is encrypted in transit over HTTPS/TLS (<code>usesCleartextTraffic=false</code> on Android) and protected by PostgreSQL Row Level Security (RLS), keeping personal expenses private even within shared family groups. Android cloud backup is disabled (<code>allowBackup=false</code>) and sensitive SharedPreferences/databases are excluded from backup rules.
          </p>
          <p>
            <strong>Bill OCR Privacy:</strong> Bill scanning runs in your browser/WebView using Tesseract.js (which may load OCR worker or language files over HTTPS when scanning). Bill images are uploaded to your private Supabase Storage folder (<code>bill-uploads/&lt;your-user-id&gt;/</code>) only when you explicitly turn on the opt-in save toggle.
          </p>
          <p>
            <strong>Microphone &amp; Voice Entry (<code>RECORD_AUDIO</code>):</strong> Requested only when you use voice entry. On Android, PaisaBachao uses the system <code>SpeechRecognizer</code> with <code>EXTRA_PREFER_OFFLINE=true</code> (on-device recognition is <strong>preferred, not guaranteed</strong>; audio may be processed by your device or browser&apos;s speech provider if an offline language pack is absent). PaisaBachao does not store raw voice audio on its servers — only parsed transaction drafts/entries may be saved. Optional spoken confirmations use the device&apos;s <code>TextToSpeech</code> engine. Typed entry is always available as a fallback.
          </p>
          <p>
            <strong>Optional Mobile &amp; Browser Notifications:</strong> When enabled, PaisaBachao displays bill due reminders, monthly budget alerts, wishlist target price alerts, and (if you enabled Android payment detection) sanitized payment draft alerts directly in your device tray. On Android, reminders run locally using <code>POST_NOTIFICATIONS</code> and <code>RECEIVE_BOOT_COMPLETED</code> without Firebase or sending alert content off-device. Financial notifications are <strong>protected on the lock screen by default</strong> using <code>VISIBILITY_PRIVATE</code> and generic public placeholder text (no amounts, bill names, or merchants). When <em>Hide financial amounts</em> is turned on, currency amounts are also omitted inside the unlocked notification shade. Pausing alerts, signing out, or switching accounts cancels scheduled alarms and clears previous-account notifications on the device. OS notification permission is respected per device.
          </p>
          <p>
            <strong>Optional Android Payment Notification Access:</strong> On the PaisaBachao Android app only (never in web browsers), you may optionally enable <em>Payment Notification Detection</em>, which is <strong>OFF by default</strong>. After reading an in-app prominent disclosure and giving affirmative consent, Android&apos;s <code>NotificationListenerService</code> inspects notifications <strong>strictly from the specific payment and bank apps you select</strong> (including while the app is closed). Parsing runs entirely <strong>on your device</strong> to identify clear, successful outgoing payments for your review inside <strong>Expenses → Review Transactions</strong>. OTPs, verification codes, SMS/chat apps, incoming credits, refunds, failed/pending alerts, and payment requests are ignored. Raw notification text, OTPs, account/card numbers, and full UPI IDs are <strong>never stored, logged, or uploaded</strong>. Only a 24-character (96-bit) one-way SHA-256 digest prefix of a verified payment reference (such as a UTR) may be stored locally on the device to merge duplicate UPI + bank alerts. Pending suggestions remain isolated to your active account or Guest profile on the device and are <strong>never</strong> added to budgets, reports, or Supabase unless you explicitly tap <strong>Approve</strong>. You can pause detection, edit selected apps, clear pending suggestions, or revoke Android Notification Access in system settings at any time.
          </p>
          <p>
            <strong>Optional Encrypted Backups &amp; Google Drive (<code>drive.file</code>):</strong> You can export client-side AES-256-GCM encrypted <code>.pbbackup</code> files or JSON/CSV backups locally. If a deployment enables optional Google Drive backup OAuth (using the least-privilege <code>drive.file</code> scope), PaisaBachao stores your connected Google email and a server-side encrypted refresh token solely to manage your backups. You can disconnect Drive backup at any time.
          </p>
          <p>
            <strong>Third-Party Service Providers &amp; External Assets:</strong> Depending on the features you use, requests may interact with Supabase (authentication, PostgreSQL database, private file storage), Google (OAuth sign-in, optional Drive <code>drive.file</code> backup, and Google Fonts typography loaded from <code>fonts.googleapis.com</code>/<code>fonts.gstatic.com</code>), your device or browser&apos;s speech recognition provider (when using voice entry), and Tesseract.js CDN assets (when running bill OCR).
          </p>
          <p>
            <strong>Data Retention, Export &amp; Account Deletion:</strong> Account data is retained while your account remains active. You can export your personal data as JSON/CSV at any time. You can permanently delete your account, cloud data, authenticated contact messages, and saved bill images instantly from <strong>Settings → Delete Account Permanently</strong>, or submit a deletion request without signing in via our public{' '}
            <Link to="/delete-account" className="font-bold text-[#087F5B] hover:underline">
              Account &amp; Data Deletion page
            </Link>
            . Unauthenticated deletion/contact inquiries are kept in <code>contact_messages</code> only until processed and purged.
          </p>
          <p>
            <strong>Privacy Contact:</strong> For privacy or data-deletion questions, use our{' '}
            <Link to="/contact" className="font-semibold text-[#087F5B] hover:underline">
              Contact Us
            </Link>{' '}
            form or{' '}
            <Link to="/delete-account" className="font-semibold text-[#087F5B] hover:underline">
              Delete Account page
            </Link>
            {supportEmail ? (
              <>
                {' '}
                (email:{' '}
                <a href={`mailto:${supportEmail}`} className="font-semibold text-[#087F5B] hover:underline">
                  {supportEmail}
                </a>
                )
              </>
            ) : null}
            .
          </p>
        </div>
      </div>
    </PublicLayout>
  );
};

export const TermsPage: React.FC = () => (
  <PublicLayout>
    <div className="mx-auto max-w-4xl px-4 py-14 sm:px-6 space-y-5">
      <h1 className="text-3xl font-bold tracking-tight">Terms & Conditions</h1>
      <div className="pb-card p-6 space-y-4 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
        <p>
          <strong>Informational Tool:</strong> PaisaBachao is a personal household budgeting and price-comparison organizer. It is not a bank, investment advisor, or payment processor.
        </p>
        <p>
          <strong>Price & Plan Accuracy:</strong> Manual price quotes, curated mobile recharge references, and saved offers must be verified on the respective merchant or operator checkout page before completing payment. Delivery fees, minimum order thresholds, and stock availability can change at any time.
        </p>
        <p>
          <strong>Authorized Integrations:</strong> PaisaBachao strictly prohibits automated scraping or bypassing anti-bot protections on third-party stores. Outbound links may direct to official merchant or operator websites.
        </p>
      </div>
    </div>
  </PublicLayout>
);
