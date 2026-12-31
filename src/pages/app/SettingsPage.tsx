import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Download, Mic, RotateCcw, SlidersHorizontal, Smartphone, Trash2, Upload } from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { DeviceNotificationsSettingsCard } from '@/components/settings/DeviceNotificationsSettingsCard';
import { NotificationAccessSettingsCard } from '@/components/settings/NotificationAccessSettingsCard';
import { BackupRestoreCard } from '@/components/settings/BackupRestoreCard';
import { AppUpdateAboutCard } from '@/components/settings/AppUpdateAboutCard';
import {
  DASHBOARD_SECTION_TOGGLES,
  resolveDashboardSections,
} from '@/lib/dashboardPrefs';
import {
  disableAppPinLock,
  enableAppPinLock,
  isBiometricPlatformAvailable,
  loadAppLockConfig,
} from '@/lib/appLock';
import { useAuth } from '@/context/AuthContext';
import { useBranding } from '@/context/BrandingContext';
import { useData } from '@/context/DataContext';
import { useTheme } from '@/context/ThemeContext';
import { usePwaInstall } from '@/lib/pwaInstall';
import {
  buildCloudRestorePreview,
  parseBackupJsonToState,
  type CloudRestorePreview,
  type CloudRestoreResult,
} from '@/lib/backupRestore';
import type { CurrencyCode, LanguageCode, ThemeMode } from '@/types/domain';

export const SettingsPage: React.FC = () => {
  const { user, deleteAccount } = useAuth();
  const { brand, isDevPreviewAllowed, isPreviewActive, resetBranding } = useBranding();
  const {
    data,
    updateProfile,
    exportAllPersonalData,
    restoreCloudMerge,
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
  const [jsonRestorePreview, setJsonRestorePreview] = useState<{
    fileName: string;
    preview: CloudRestorePreview;
  } | null>(null);
  const [jsonRestoring, setJsonRestoring] = useState(false);
  const [jsonRestoreResult, setJsonRestoreResult] = useState<CloudRestoreResult | null>(null);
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
      name: name.trim() || `${brand.companyName} User`,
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
    setJsonRestoreResult(null);
    try {
      const text = await file.text();
      const { state, sourceSchema } = parseBackupJsonToState(text, user?.id ?? 'guest');
      const preview = buildCloudRestorePreview(state, data, sourceSchema);
      setJsonRestorePreview({ fileName: file.name, preview });
    } catch (err) {
      setJsonRestorePreview(null);
      pushToast(err instanceof Error ? err.message : 'Invalid backup JSON file.', 'error');
    }
  };

  const handleConfirmJsonRestore = async () => {
    if (!jsonRestorePreview || jsonRestoring) return;
    setJsonRestoring(true);
    setJsonRestoreResult(null);
    try {
      const res = await restoreCloudMerge(jsonRestorePreview.preview.incoming);
      setJsonRestoreResult(res);
      if (res.status === 'verified') {
        setJsonRestorePreview(null);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Backup restore failed.';
      setJsonRestoreResult({
        status: 'error',
        verifiedCounts: {
          categories: 0,
          accounts: 0,
          udharEntries: 0,
          recurringRules: 0,
          incomes: 0,
          expenses: 0,
          goals: 0,
          billReminders: 0,
          billHistory: 0,
          shoppingLists: 0,
          shoppingItems: 0,
          storeConfigs: 0,
          priceQuotes: 0,
          savedComparisons: 0,
          wishlist: 0,
          rechargePlans: 0,
          offers: 0,
        },
        totalVerified: 0,
        failedCount: 1,
        missingTables: [],
        udharConflicts: [],
        errors: [msg],
        message: msg,
      });
      pushToast(msg, 'error');
    } finally {
      setJsonRestoring(false);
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

        <form onSubmit={handleSaveProfile} className="pb-card p-3.5 sm:p-5 space-y-3.5">
          <h2 className="pb-heading-section">Profile & Preferences</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="settings-name" className="mb-1 block text-xs font-semibold">Full Name</label>
              <input
                id="settings-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="pb-input"
              />
            </div>
            <div>
              <label htmlFor="settings-email" className="mb-1 block text-xs font-semibold">Email</label>
              <input
                id="settings-email"
                type="text"
                disabled
                value={user?.email || 'Guest Mode (No email linked)'}
                className="pb-input opacity-70"
              />
            </div>
            <div>
              <label htmlFor="settings-city" className="mb-1 block text-xs font-semibold">City (Optional)</label>
              <input
                id="settings-city"
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="e.g. Bengaluru, Pune, Jaipur"
                className="pb-input"
              />
            </div>
            <div>
              <label htmlFor="settings-pincode" className="mb-1 block text-xs font-semibold">6-Digit PIN Code (Optional)</label>
              <input
                id="settings-pincode"
                type="text"
                maxLength={6}
                value={pinCode}
                onChange={(e) => setPinCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="e.g. 560001"
                className="pb-input"
              />
            </div>
            <div>
              <label htmlFor="settings-budget" className="mb-1 block text-xs font-semibold">Monthly Budget</label>
              <input
                id="settings-budget"
                type="number"
                min={0}
                step="0.01"
                value={monthlyBudget}
                onChange={(e) => setMonthlyBudget(e.target.value)}
                className="pb-input"
              />
            </div>
            <div>
              <label htmlFor="settings-timezone" className="mb-1 block text-xs font-semibold">Timezone</label>
              <select
                id="settings-timezone"
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                className="pb-input"
              >
                <option value="Asia/Kolkata">India Standard Time (Asia/Kolkata)</option>
                <option value="UTC">UTC</option>
              </select>
            </div>
            <div>
              <label htmlFor="settings-currency" className="mb-1 block text-xs font-semibold">Currency (INR default)</label>
              <select
                id="settings-currency"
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
                <option value="gu">ગુજરાતી</option>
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
                className="h-5 w-5 accent-[var(--pb-primary)]"
              />
              Easy Mode / Aasaan Mode (larger buttons, simple home screen, reduced motion)
            </label>
            <label className="flex min-h-[44px] items-center gap-3 font-medium">
              <input
                type="checkbox"
                checked={largeTextMode}
                onChange={(e) => setLargeTextMode(e.target.checked)}
                className="h-5 w-5 accent-[var(--pb-primary)]"
              />
              Large Text Mode (18–20px readable body text for senior citizens)
            </label>
            <label className="flex min-h-[44px] items-center gap-3 font-medium">
              <input
                type="checkbox"
                checked={highContrastMode}
                onChange={(e) => setHighContrastMode(e.target.checked)}
                className="h-5 w-5 accent-[var(--pb-primary)]"
              />
              High Contrast Mode (stronger borders & maximum contrast)
            </label>
            <label className="flex min-h-[44px] items-center gap-3 font-medium">
              <input
                type="checkbox"
                checked={hideAmounts}
                onChange={(e) => setHideAmounts(e.target.checked)}
                className="h-5 w-5 accent-[var(--pb-primary)]"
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
                className="h-5 w-5 accent-[var(--pb-primary)]"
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
                className="h-5 w-5 accent-[var(--pb-primary)]"
              />
              Bill & EMI reminders
            </label>
          </div>

          <button type="submit" className="pb-btn-primary">
            Save All Settings
          </button>
        </form>

        {/* Customize Home Dashboard (synced across Web & Android via profiles.dashboard_prefs) */}
        <section
          className="pb-card p-3.5 sm:p-5 space-y-3"
          aria-labelledby="settings-customize-home-heading"
        >
          <div className="flex items-center gap-2">
            <SlidersHorizontal
              className="h-5 w-5 text-[var(--pb-primary-text)]"
              aria-hidden="true"
            />
            <h2 id="settings-customize-home-heading" className="pb-heading-section">
              Customize Home
            </h2>
          </div>
          <p className="text-xs text-[var(--pb-text-secondary)]">
            Choose which optional sections appear on your Home dashboard. Preferences sync automatically across Web and Android APK.
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            {(() => {
              const currentSections = resolveDashboardSections(
                data.profile.dashboardSections,
                data.profile.simpleMode,
              );
              return DASHBOARD_SECTION_TOGGLES.map((item) => (
                <label
                  key={item.key}
                  className="flex min-h-[48px] cursor-pointer items-start gap-3 rounded-xl border border-[var(--pb-border)] p-3 text-sm font-medium hover:bg-[var(--pb-surface-muted)]/60"
                >
                  <input
                    id={`settings-home-${item.key}`}
                    type="checkbox"
                    checked={currentSections[item.key]}
                    onChange={() => {
                      const nextVal = !currentSections[item.key];
                      void updateProfile({
                        dashboardSections: {
                          ...currentSections,
                          [item.key]: nextVal,
                        },
                      }).then((res) => {
                        if (res.ok) {
                          pushToast(
                            `${item.label} turned ${nextVal ? 'ON' : 'OFF'}.`,
                            res.savedLocalOnly ? 'info' : 'success',
                          );
                        }
                      });
                    }}
                    className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--pb-primary)]"
                  />
                  <span className="min-w-0">
                    <span className="block text-xs sm:text-sm font-semibold">{item.label}</span>
                    <span className="block text-[11px] font-normal text-[var(--pb-text-secondary)]">
                      {item.description}
                    </span>
                  </span>
                </label>
              ));
            })()}
          </div>
        </section>

        {/* Voice Entry preferences (synced across Web & Android via profiles) */}
        <section className="pb-card p-3.5 sm:p-5 space-y-3" aria-labelledby="settings-voice-heading">
          <div className="flex items-center gap-2">
            <Mic className="h-5 w-5 text-[var(--pb-primary-text)]" aria-hidden="true" />
            <h2 id="settings-voice-heading" className="pb-heading-section">
              Voice Entry
            </h2>
          </div>
          <p className="text-xs text-[var(--pb-text-secondary)]">
            Control hands-free direct saving when speaking expenses or income. Uncertain amounts, questions, negative commands (like &ldquo;save mat karo&rdquo;), transfers, and Udhar always stay on the review screen.
          </p>

          <div className="space-y-2.5 text-sm">
            <label className="flex min-h-[44px] items-start gap-3 font-medium">
              <input
                id="settings-voice-save-on-command"
                type="checkbox"
                checked={data.profile.voiceSaveOnCommand !== false}
                onChange={(e) => {
                  const nextVal = e.target.checked;
                  void updateProfile({ voiceSaveOnCommand: nextVal }).then((res) => {
                    if (res.ok) {
                      pushToast(
                        res.savedLocalOnly
                          ? `Save on Voice Command turned ${nextVal ? 'ON' : 'OFF'} on this device (apply Supabase migration 0010 to sync across devices).`
                          : `Save on Voice Command turned ${nextVal ? 'ON' : 'OFF'}.`,
                        res.savedLocalOnly ? 'info' : 'success',
                      );
                    }
                  });
                }}
                className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--pb-primary)]"
              />
              <span>
                <span className="block font-semibold">Save on Voice Command</span>
                <span className="block text-xs font-normal text-[var(--pb-text-secondary)]">
                  Default ON. Directly saves valid, high-confidence entries when you say Save, Add, Entry, Save karo, Add karo, Entry karo, or सेव करो (with Undo). When OFF, always shows the review screen before saving.
                </span>
              </span>
            </label>

            <label
              className={`flex min-h-[44px] items-start gap-3 font-medium ${
                data.profile.voiceSaveOnCommand === false ? 'opacity-60' : ''
              }`}
            >
              <input
                id="settings-quick-voice-save"
                type="checkbox"
                disabled={data.profile.voiceSaveOnCommand === false}
                checked={Boolean(data.profile.quickVoiceSave)}
                onChange={(e) => {
                  const nextVal = e.target.checked;
                  void updateProfile({ quickVoiceSave: nextVal }).then((res) => {
                    if (res.ok) {
                      pushToast(
                        `Auto-save without command turned ${nextVal ? 'ON' : 'OFF'}.`,
                        'success',
                      );
                    }
                  });
                }}
                className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--pb-primary)]"
              />
              <span>
                <span className="block font-semibold">Auto-save without a spoken command (Opt-in)</span>
                <span className="block text-xs font-normal text-[var(--pb-text-secondary)]">
                  Default OFF. Saves only single high-confidence expenses immediately without saying Save. Disabled while Save on Voice Command is OFF.
                </span>
              </span>
            </label>

            <label className="flex min-h-[44px] items-start gap-3 font-medium">
              <input
                id="settings-voice-spoken-confirm"
                type="checkbox"
                checked={Boolean(data.profile.voiceGuidance)}
                onChange={(e) => {
                  const nextVal = e.target.checked;
                  void updateProfile({ voiceGuidance: nextVal }).then((res) => {
                    if (res.ok) {
                      pushToast(
                        res.savedLocalOnly
                          ? `Spoken confirmation turned ${nextVal ? 'ON' : 'OFF'} on this device.`
                          : `Spoken confirmation turned ${nextVal ? 'ON' : 'OFF'}.`,
                        res.savedLocalOnly ? 'info' : 'success',
                      );
                    }
                  });
                }}
                className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--pb-primary)]"
              />
              <span>
                <span className="block font-semibold">Spoken confirmation (Optional)</span>
                <span className="block text-xs font-normal text-[var(--pb-text-secondary)]">
                  Reads a brief confirmation aloud after saving. Speech recognition pauses so the app never listens to its own audio.
                </span>
              </span>
            </label>
          </div>
        </section>

        {/* Mobile & Browser Notifications (Android local alarms + Web/PWA open-tab alerts) */}
        <DeviceNotificationsSettingsCard />

        {/* Android Payment Notification Access (Opt-in, Default OFF, Honest on Web) */}
        <NotificationAccessSettingsCard />

        {/* Development-only White Label Branding Preview link (excluded from production bundle) */}
        {import.meta.env.DEV && isDevPreviewAllowed ? (
          <section className="pb-card border-dashed border-[var(--pb-primary)]/40 p-3.5 sm:p-5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="pb-heading-section">White Label Branding Preview (Dev Only)</h2>
                <p className="text-xs text-[var(--pb-text-secondary)]">
                  Preview sample brands, themes, custom colors, and logo fallbacks without changing the database.
                  {isPreviewActive ? ` Currently previewing: ${brand.displayName}.` : ''}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {isPreviewActive ? (
                  <button
                    type="button"
                    onClick={resetBranding}
                    className="pb-btn-secondary min-h-[44px] px-3 text-xs"
                  >
                    Reset Brand
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => navigate('/dev/branding-preview')}
                  className="pb-btn-primary min-h-[44px] px-3.5 text-xs"
                >
                  Open Branding Preview
                </button>
              </div>
            </div>
          </section>
        ) : null}

        {/* User-controlled PWA Install */}
        <div className="pb-card p-6 space-y-3">
          <h2 className="pb-heading-section flex items-center gap-2">
            <Smartphone className="h-5 w-5 text-[var(--pb-primary-text)]" />
            Install {brand.appName} App
          </h2>
          <p className="text-xs text-[var(--pb-text-secondary)]">
            Install {brand.appName} on your home screen for quick offline expense entry and standalone mobile view.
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
            <div className="flex flex-wrap items-end gap-2">
              <div>
                <label htmlFor="settings-new-pin" className="mb-1 block text-xs font-semibold">
                  4–6 digit PIN
                </label>
                <input
                  id="settings-new-pin"
                  type="password"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="4–6 digit PIN"
                  value={newPin}
                  onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  className="pb-input max-w-[160px] text-sm"
                />
              </div>
              <div>
                <label htmlFor="settings-autolock" className="mb-1 block text-xs font-semibold">
                  Auto-lock timeout
                </label>
                <select
                  id="settings-autolock"
                  value={autoLockMin}
                  onChange={(e) => setAutoLockMin(Number(e.target.value))}
                  className="pb-input max-w-[180px] text-sm"
                >
                  <option value={0}>Immediate on reopen</option>
                  <option value={1}>After 1 min</option>
                  <option value={2}>After 2 mins</option>
                  <option value={5}>After 5 mins</option>
                  <option value={15}>After 15 mins</option>
                </select>
              </div>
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
        <div className="pb-card p-3.5 sm:p-5 space-y-3.5">
          <h2 className="pb-heading-section">Personal Data Export & Backup Restore</h2>
          <p className="text-xs text-[var(--pb-text-secondary)]">
            Export all your personal data as JSON or restore from a {brand.appName} V1/V2/V3/V4 backup file.
            {user ? ' Signed-in restore merges missing records into Supabase with read-back verification.' : ''}
          </p>
          <div className="flex flex-wrap gap-2.5">
            <button type="button" onClick={exportAllPersonalData} className="pb-btn-secondary">
              <Download className="h-4 w-4" /> Export Data (JSON)
            </button>
            <label className="pb-btn-secondary cursor-pointer">
              <Upload className="h-4 w-4" /> Restore Backup JSON
              <input
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={(e) => {
                  void handleImportFile(e.target.files?.[0]);
                  e.target.value = '';
                }}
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

          {jsonRestoreResult ? (
            <div
              role={jsonRestoreResult.status === 'verified' ? 'status' : 'alert'}
              className={`rounded-xl border p-3 text-xs font-medium ${
                jsonRestoreResult.status === 'verified'
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-100'
                  : jsonRestoreResult.status === 'needs_review' || jsonRestoreResult.status === 'offline'
                    ? 'border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100'
                    : 'border-red-300 bg-red-50 text-red-950 dark:border-red-800 dark:bg-red-950/40 dark:text-red-100'
              }`}
            >
              {jsonRestoreResult.message}
            </div>
          ) : null}

          {jsonRestorePreview ? (
            <div className="rounded-xl border border-[var(--pb-primary)]/40 bg-[var(--pb-primary-light)] p-3.5 text-xs space-y-2">
              <div className="font-extrabold">Restore Preview: {jsonRestorePreview.fileName}</div>
              <div>
                {jsonRestorePreview.preview.totalNew} new record(s) to restore •{' '}
                {jsonRestorePreview.preview.totalSkipped} duplicate(s) skipped
                {jsonRestorePreview.preview.udharConflicts.length > 0
                  ? ` • ${jsonRestorePreview.preview.udharConflicts.length} Udhar conflict(s) (Needs review — will NOT overwrite cloud)`
                  : ''}
              </div>
              <div className="text-[11px] text-[var(--pb-text-secondary)]">
                Expenses: +{jsonRestorePreview.preview.newCounts.expenses} • Incomes: +
                {jsonRestorePreview.preview.newCounts.incomes} • Accounts: +
                {jsonRestorePreview.preview.newCounts.accounts} • Udhar: +
                {jsonRestorePreview.preview.newCounts.udharEntries} • Bills: +
                {jsonRestorePreview.preview.newCounts.billReminders} • Recurring: +
                {jsonRestorePreview.preview.newCounts.recurringRules} • Goals: +
                {jsonRestorePreview.preview.newCounts.goals}
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  disabled={jsonRestoring}
                  onClick={() => void handleConfirmJsonRestore()}
                  className="pb-btn-primary min-h-[44px] px-4 text-xs"
                >
                  {jsonRestoring
                    ? 'Verifying & Restoring…'
                    : user
                      ? 'Restore Missing to Cloud (Merge)'
                      : 'Merge Backup Locally'}
                </button>
                <button
                  type="button"
                  disabled={jsonRestoring}
                  onClick={() => setJsonRestorePreview(null)}
                  className="pb-btn-secondary min-h-[44px] px-3 text-xs"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : null}
        </div>

        {/* Android Settings → About → Check for Updates (Play In-App Updates, renders null on Web/PWA) */}
        <AppUpdateAboutCard />

        {/* Account Deletion */}
        <div className="pb-card border-red-200 p-6 space-y-3 dark:border-red-900">
          <h2 className="pb-heading-section text-[#C2413B]">
            {user ? 'Delete Account Permanently' : 'Clear Local Guest Data'}
          </h2>
          <p className="text-xs text-[var(--pb-text-secondary)]">
            {user
              ? 'Permanently deletes your Supabase account, profile, expenses, shopping lists, and privately saved bill images.'
              : `Clears your ${brand.appName} Guest session data from this browser.`}{' '}
            <Link to="/delete-account" className="font-semibold text-[#087F5B] hover:underline">
              Deletion details &amp; web request
            </Link>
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
          title={user ? `Delete your ${brand.appName} account?` : 'Clear local Guest data?'}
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
