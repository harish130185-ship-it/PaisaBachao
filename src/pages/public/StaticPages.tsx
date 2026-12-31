import React, { useState } from 'react';
import { PublicLayout } from '@/components/layout/PublicLayout';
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

export const PrivacyPage: React.FC = () => (
  <PublicLayout>
    <div className="mx-auto max-w-4xl px-4 py-14 sm:px-6 space-y-5">
      <h1 className="text-3xl font-bold tracking-tight">Privacy Policy</h1>
      <div className="pb-card p-6 space-y-4 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
        <p>
          <strong>Data Minimization:</strong> PaisaBachao collects only the profile fields needed for budgeting and PIN-code store filtering (name, email, preferred language, optional city/PIN code, monthly budget, and notification preferences). We do not ask for Aadhaar, PAN, bank account numbers, or card PINs.
        </p>
        <p>
          <strong>Local vs Cloud Storage:</strong> In Guest Mode, all records remain exclusively in your browser&apos;s LocalStorage. When signed into a Supabase account, your records are protected by PostgreSQL Row Level Security (RLS), ensuring personal expenses remain private even within shared family groups.
        </p>
        <p>
          <strong>Bill OCR Privacy:</strong> Bill scanning runs locally in your browser using Tesseract.js. Bill images are stored privately in your account only when you explicitly check the opt-in toggle to save them.
        </p>
        <p>
          <strong>Optional Mobile &amp; Browser Notifications:</strong> When you allow notifications, PaisaBachao sends your existing bill due reminders, monthly budget alerts, wishlist target price alerts, and (on Android if you enabled payment detection) sanitized payment draft alerts directly to your device tray. On Android, these alerts and scheduled bill reminders run locally on your device using <code>POST_NOTIFICATIONS</code> and <code>RECEIVE_BOOT_COMPLETED</code> without sending data off-device or using Firebase. When <em>Hide financial amounts</em> is enabled, currency amounts are omitted from system notifications.
        </p>
        <p>
          <strong>Optional Android Payment Notification Access:</strong> On the PaisaBachao Android app only (never in web browsers), you may optionally enable <em>Payment Notification Detection</em>, which is <strong>OFF by default</strong>. After reading an in-app prominent disclosure and giving affirmative consent, Android&apos;s <code>NotificationListenerService</code> inspects notifications <strong>strictly from the specific payment and bank apps you select</strong> (including while the app is closed). Parsing runs entirely <strong>on your device</strong> to identify clear, successful outgoing payments for your review inside <strong>Expenses → Review Transactions</strong>. OTPs, verification codes, SMS/chat apps, incoming credits, refunds, failed/pending alerts, and payment requests are ignored. Raw notification text, OTPs, account/card numbers, and full UPI IDs are <strong>never stored, logged, or uploaded</strong>. Only a one-way SHA-256 digest prefix of a verified payment reference (such as a UTR) may be stored locally on the device to merge duplicate UPI + bank alerts. Pending suggestions remain isolated to your active account or Guest profile on the device and are <strong>never</strong> added to budgets, reports, or Supabase unless you explicitly tap <strong>Approve</strong>. You can pause detection, edit selected apps, clear pending suggestions, or revoke Android Notification Access in system settings at any time.
        </p>
        <p>
          <strong>Export & Account Deletion:</strong> You can export all your personal data as JSON/CSV or permanently delete your account and stored bill files at any time from Account & Settings.
        </p>
      </div>
    </div>
  </PublicLayout>
);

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
