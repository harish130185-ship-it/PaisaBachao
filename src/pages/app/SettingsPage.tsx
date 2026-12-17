import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Download, RotateCcw, Smartphone, Trash2, Upload } from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { NotificationAccessSettingsCard } from '@/components/settings/NotificationAccessSettingsCard';
import { BackupRestoreCard } from '@/components/settings/BackupRestoreCard';
import {
  disableAppPinLock,
  enableAppPinLock,
  isBiometricPlatformAvailable,
  loadAppLockConfig,
} from '@/lib/appLock';
import { useAuth } from '@/context/AuthContext';
import { useData } from '@/context/DataContext';
import { useTheme } from '@/context/ThemeContext';
import { usePwaInstall } from '@/lib/pwaInstall';
import type { CurrencyCode, LanguageCode, ThemeMode } from '@/types/domain';

export const SettingsPage: React.FC = () => {
  const { user, deleteAccount } = useAuth();
  const {
    data,
    updateProfile,
    exportAllPersonalData,
    restoreFromBackupJson,
    pushToast,
  } = useData();
  const { theme, setTheme } = useTheme();
  const { canInstall, isInstalled, promptInstall } = usePwaInstall();
  const navigate = useNavigate();

  const [name, setName] = useState(data.profile.name);
  const [city, setCity] = useState(data.profile.city);
  const [pinCode, setPinCode] = useState(data.profile.pinCode);
  const [monthlyBudget, setMonthlyBudget] = useState(String(data.profile.monthlyBudget));
  const [language, setLanguage] = useState<LanguageCode>(data.profile.preferredLanguage);
  const [currency, setCurrency] = useState<CurrencyCode>(data.profile.currency);
  const [timezone, setTimezone] = useState(data.profile.timezone || 'Asia/Kolkata');
  const [largeTextMode, setLargeTextMode] = useState(data.profile.largeTextMode);
  const [easyMode, setEasyMode] = useState(data.profile.easyMode);
  const [highContrastMode, setHighContrastMode] = useState(data.profile.highContrastMode);
  const [hideAmounts, setHideAmounts] = useState(data.profile.hideAmounts);
  const [notifications, setNotifications] = useState(data.profile.notifications);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [pinEnabled, setPinEnabled] = useState<boolean>(() => Boolean(loadAppLockConfig()));
  const [newPin, setNewPin] = useState('');
  const [autoLockMin, setAutoLockMin] = useState<number>(() => loadAppLockConfig()?.autoLockMinutes ?? 2);
  const biometricCapable = isBiometricPlatformAvailable();

  // Sync local inputs whenever profile hydrates asynchronously
  useEffect(() => {
    setName(data.profile.name);
    setCity(data.profile.city);
    setPinCode(data.profile.pinCode);
    setMonthlyBudget(String(data.profile.monthlyBudget));
    setLanguage(data.profile.preferredLanguage);
    setCurrency(data.profile.currency);
    setTimezone(data.profile.timezone || 'Asia/Kolkata');
    setLargeTextMode(data.profile.largeTextMode);
    setEasyMode(data.profile.easyMode);
    setHighContrastMode(data.profile.highContrastMode);
    setHideAmounts(data.profile.hideAmounts);
    setNotifications(data.profile.notifications);
  }, [data.profile]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pinCode && !/^[0-9]{6}$/.test(pinCode)) {
      pushToast('Indian PIN code must be exactly 6 digits.', 'error');
      return;
    }
    const res = await updateProfile({
      name: name.trim() || 'PaisaBachao User',
      city: city.trim(),
      pinCode: pinCode.trim(),
      monthlyBudget: Math.max(0, Number(monthlyBudget) || 0),
      preferredLanguage: language,
      currency,
      timezone,
      largeTextMode,
      easyMode,
      highContrastMode,
      hideAmounts,
      notifications,
    });
    if (res.ok) {
      pushToast('Profile, accessibility, and theme preferences saved.', 'success');
    }
  };

  const handleImportFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      await restoreFromBackupJson(text);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Invalid backup JSON file.', 'error');
    }
  };

  return (
    <AppShell>
      <div className="space-y-6 max-w-4xl">
        <div>
          <h1 className="pb-heading-screen">Settings, Accessibility & Backup</h1>
          <p className="text-sm text-[var(--pb-text-secondary)]">
            Customize language, Easy Mode, High Contrast, Large Text, backup export/restore, and app installation.
          </p>
        </div>

        <form onSubmit={handleSaveProfile} className="pb-card p-6 space-y-5">
          <h2 className="pb-heading-section">Profile & Preferences</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold">Full Name</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="pb-input"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Email</label>
              <input
                type="text"
                disabled
                value={user?.email || 'Guest Mode (No email linked)'}
                className="pb-input opacity-70"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">City (Optional)</label>
              <input
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="e.g. Bengaluru, Pune, Jaipur"
                className="pb-input"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">6-Digit PIN Code (Optional)</label>
              <input
                type="text"
                maxLength={6}
                value={pinCode}
                onChange={(e) => setPinCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="e.g. 560001"
                className="pb-input"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Monthly Budget</label>
              <input
                type="number"
                min={0}
                step={100}
                value={monthlyBudget}
                onChange={(e) => setMonthlyBudget(e.target.value)}
                className="pb-input"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Timezone</label>
              <select
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                className="pb-input"
              >
                <option value="Asia/Kolkata">India Standard Time (Asia/Kolkata)</option>
                <option value="UTC">UTC</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Currency (INR default)</label>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                className="pb-input"
              >
                <option value="INR">INR (₹)</option>
                <option value="USD">USD ($)</option>
              </select>
            </div>
            <div>
              <label htmlFor="settings-language" className="mb-1 block text-xs font-semibold">Language</label>
              <select
                id="settings-language"
                value={language}
                onChange={(e) => setLanguage(e.target.value as LanguageCode)}
                className="pb-input"
              >
                <option value="en">English</option>
                <option value="hi">हिंदी</option>
                <option value="hg">Hinglish</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="settings-theme" className="mb-1 block text-xs font-semibold">Appearance Theme</label>
              <select
                id="settings-theme"
                value={theme}
                onChange={(e) => setTheme(e.target.value as ThemeMode)}
                className="pb-input"
              >
                <option value="light">Light Mode</option>
                <option value="dark">Dark Mode</option>
                <option value="system">System Default</option>
              </select>
            </div>
          </div>

          <div className="space-y-3 border-t border-[var(--pb-border)] pt-4 text-sm">
            <div className="font-bold">Accessibility, Easy Mode & Privacy</div>
            <label className="flex min-h-[44px] items-center gap-3 font-medium">
              <input
                type="checkbox"
                checked={easyMode}
                onChange={(e) => setEasyMode(e.target.checked)}
                className="h-5 w-5 accent-[#087F5B]"
              />
              Easy Mode / Aasaan Mode (larger buttons, simple home screen, reduced motion)
            </label>
            <label className="flex min-h-[44px] items-center gap-3 font-medium">
              <input
                type="checkbox"
                checked={largeTextMode}
                onChange={(e) => setLargeTextMode(e.target.checked)}
                className="h-5 w-5 accent-[#087F5B]"
              />
              Large Text Mode (18–20px readable body text for senior citizens)
            </label>
            <label className="flex min-h-[44px] items-center gap-3 font-medium">
              <input
                type="checkbox"
                checked={highContrastMode}
                onChange={(e) => setHighContrastMode(e.target.checked)}
                className="h-5 w-5 accent-[#087F5B]"
              />
              High Contrast Mode (stronger borders & maximum contrast)
            </label>
            <label className="flex min-h-[44px] items-center gap-3 font-medium">
              <input
                type="checkbox"
                checked={hideAmounts}
                onChange={(e) => setHideAmounts(e.target.checked)}
                className="h-5 w-5 accent-[#087F5B]"
              />
              Hide financial amounts on Home by default (Privacy)
            </label>
            <label className="flex min-h-[44px] items-center gap-3 font-medium">
              <input
                type="checkbox"
                checked={notifications.budgetAlerts}
                onChange={(e) =>
                  setNotifications((prev) => ({ ...prev, budgetAlerts: e.target.checked }))
                }
                className="h-5 w-5 accent-[#087F5B]"
              />
              Budget limit alerts
            </label>
            <label className="flex min-h-[44px] items-center gap-3 font-medium">
              <input
                type="checkbox"
                checked={notifications.billReminders}
                onChange={(e) =>
                  setNotifications((prev) => ({ ...prev, billReminders: e.target.checked }))
                }
                className="h-5 w-5 accent-[#087F5B]"
              />
              Bill & EMI reminders
            </label>
          </div>

          <button type="submit" className="pb-btn-primary">
            Save All Settings
          </button>
        </form>

        {/* Android Payment Notification Access (Opt-in, Default OFF, Honest on Web) */}
        <NotificationAccessSettingsCard />

        {/* User-controlled PWA Install */}
        <div className="pb-card p-6 space-y-3">
          <h2 className="pb-heading-section flex items-center gap-2">
            <Smartphone className="h-5 w-5 text-[#087F5B]" />
            Install PaisaBachao App
          </h2>
          <p className="text-xs text-[var(--pb-text-secondary)]">
            Install PaisaBachao on your home screen for quick offline expense entry and standalone mobile view.
          </p>
          {isInstalled ? (
            <div className="inline-block rounded-xl bg-[#E8F8F0] px-3 py-2 text-xs font-bold text-[#065F46]">
              App is already installed on this device.
            </div>
          ) : canInstall ? (
            <button type="button" onClick={() => void promptInstall()} className="pb-btn-primary">
              Install App Now
            </button>
          ) : (
            <p className="text-xs text-[var(--pb-text-secondary)]">
              Tip: In Chrome or Edge on mobile/desktop, tap the browser menu and select &ldquo;Add to Home Screen&rdquo; / &ldquo;Install App&rdquo;.
            </p>
          )}
        </div>

        {/* WhatsApp-style Encrypted Google Drive Backup & Restore */}
        <BackupRestoreCard />

        {/* Optional App PIN Lock (salted SHA-256; honest biometric note) */}
        <section className="pb-card p-6 space-y-3">
          <h2 className="pb-heading-section">Security & App Lock</h2>
          <p className="text-xs text-[var(--pb-text-secondary)]">
            Protect this device with a 4–6 digit PIN (stored only as a salted SHA-256 hash — never plaintext).{' '}
            {biometricCapable
              ? 'Platform WebAuthn is detected, though native fingerprint unlock requires configuring a registered passkey or Android BiometricPrompt.'
              : 'Biometric hardware prompt is unavailable in this browser; PIN lock works offline.'}
          </p>
          {pinEnabled ? (
            <div className="flex flex-wrap items-center gap-3">
              <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">
                PIN Lock Active (Auto-lock: {autoLockMin} min)
              </span>
              <button
                type="button"
                onClick={() => {
                  disableAppPinLock();
                  setPinEnabled(false);
                  window.dispatchEvent(new Event('paisabachao-applock-updated'));
                  pushToast('App PIN lock disabled.', 'info');
                }}
                className="pb-btn-secondary text-xs text-rose-600"
              >
                Disable PIN Lock
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="password"
                inputMode="numeric"
                maxLength={6}
                placeholder="4–6 digit PIN"
                value={newPin}
                onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                className="pb-input max-w-[160px] text-sm"
              />
              <select
                value={autoLockMin}
                onChange={(e) => setAutoLockMin(Number(e.target.value))}
                className="pb-input max-w-[180px] text-sm"
                aria-label="Auto-lock timeout"
              >
                <option value={0}>Immediate on reopen</option>
                <option value={1}>After 1 min</option>
                <option value={2}>After 2 mins</option>
                <option value={5}>After 5 mins</option>
                <option value={15}>After 15 mins</option>
              </select>
              <button
                type="button"
                disabled={newPin.length < 4}
                onClick={() => {
                  void enableAppPinLock(newPin, autoLockMin)
                    .then(() => {
                      setPinEnabled(true);
                      setNewPin('');
                      window.dispatchEvent(new Event('paisabachao-applock-updated'));
                      pushToast('App PIN lock enabled on this device.', 'success');
                    })
                    .catch((err) => pushToast(err instanceof Error ? err.message : 'Invalid PIN.', 'error'));
                }}
                className="pb-btn-primary text-xs"
              >
                Enable PIN Lock
              </button>
            </div>
          )}
        </section>

        {/* Export & Backup Restore */}
        <div className="pb-card p-6 space-y-4">
          <h2 className="pb-heading-section">Personal Data Export & Backup Restore</h2>
          <p className="text-xs text-[var(--pb-text-secondary)]">
            Export all your personal data as JSON or restore from a PaisaBachao V1/V2/V3 backup file.
          </p>
          <div className="flex flex-wrap gap-3">
            <button type="button" onClick={exportAllPersonalData} className="pb-btn-secondary">
              <Download className="h-4 w-4" /> Export Data (JSON)
            </button>
            <label className="pb-btn-secondary cursor-pointer">
              <Upload className="h-4 w-4" /> Restore Backup JSON
              <input
                type="file"
                accept="application/json"
                className="hidden"
                onChange={(e) => void handleImportFile(e.target.files?.[0])}
              />
            </label>
            <button
              type="button"
              onClick={() => navigate('/app/onboarding')}
              className="pb-btn-secondary"
            >
              <RotateCcw className="h-4 w-4" /> Setup Wizard
            </button>
          </div>
        </div>

        {/* Account Deletion */}
        <div className="pb-card border-red-200 p-6 space-y-3 dark:border-red-900">
          <h2 className="pb-heading-section text-[#C2413B]">
            {user ? 'Delete Account Permanently' : 'Clear Local Guest Data'}
          </h2>
          <p className="text-xs text-[var(--pb-text-secondary)]">
            {user
              ? 'Permanently deletes your Supabase account, profile, expenses, shopping lists, and privately saved bill images.'
              : 'Clears your PaisaBachao Guest session data from this browser.'}
          </p>
          <button
            type="button"
            onClick={() => setConfirmDeleteOpen(true)}
            className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-[#C2413B] px-4 py-2 text-sm font-bold text-white hover:bg-red-700"
          >
            <Trash2 className="h-4 w-4" />
            {user ? 'Delete My Account' : 'Reset Guest Data'}
          </button>
        </div>

        <ConfirmDialog
          open={confirmDeleteOpen}
          title={user ? 'Delete your PaisaBachao account?' : 'Clear local Guest data?'}
          description="This action cannot be undone. Consider exporting your personal JSON backup first."
          confirmLabel={user ? 'Yes, Delete Account' : 'Yes, Reset Data'}
          destructive
          onCancel={() => setConfirmDeleteOpen(false)}
          onConfirm={async () => {
            try {
              await deleteAccount();
              setConfirmDeleteOpen(false);
              navigate('/');
            } catch (err) {
              pushToast(
                err instanceof Error ? err.message : 'Account deletion failed.',
                'error',
              );
              setConfirmDeleteOpen(false);
            }
          }}
        />
      </div>
    </AppShell>
  );
};
