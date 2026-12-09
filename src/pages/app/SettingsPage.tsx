import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Download, RotateCcw, Trash2, Upload } from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { useAuth } from '@/context/AuthContext';
import { useData } from '@/context/DataContext';
import { useTheme } from '@/context/ThemeContext';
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
  const navigate = useNavigate();

  const [name, setName] = useState(data.profile.name);
  const [city, setCity] = useState(data.profile.city);
  const [pinCode, setPinCode] = useState(data.profile.pinCode);
  const [monthlyBudget, setMonthlyBudget] = useState(String(data.profile.monthlyBudget));
  const [language, setLanguage] = useState<LanguageCode>(data.profile.preferredLanguage);
  const [currency, setCurrency] = useState<CurrencyCode>(data.profile.currency);
  const [largeTextMode, setLargeTextMode] = useState(data.profile.largeTextMode);
  const [notifications, setNotifications] = useState(data.profile.notifications);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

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
      largeTextMode,
      notifications,
    });
    if (res.ok) {
      pushToast('Profile and preferences saved.', 'success');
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
          <h1 className="text-2xl font-bold">Account, Profile & Data Settings</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Manage personal preferences, accessibility, data export, backup restore, and account deletion.
          </p>
        </div>

        <form onSubmit={handleSaveProfile} className="pb-card p-6 space-y-5">
          <h2 className="text-lg font-bold">User Profile</h2>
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
              <label className="mb-1 block text-xs font-semibold">Currency Preference (INR default)</label>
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
              <label className="mb-1 block text-xs font-semibold">Preferred Language</label>
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value as LanguageCode)}
                className="pb-input"
              >
                <option value="en">English</option>
                <option value="hi">हिंदी</option>
                <option value="hg">Hinglish</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold">Color Theme</label>
              <select
                value={theme}
                onChange={(e) => setTheme(e.target.value as ThemeMode)}
                className="pb-input"
              >
                <option value="light">Light Mode (Default)</option>
                <option value="dark">Dark Mode</option>
                <option value="system">System Preference</option>
              </select>
            </div>
          </div>

          <div className="space-y-2 border-t border-slate-100 pt-4 text-sm dark:border-slate-800">
            <div className="font-semibold">Accessibility & Notifications</div>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={largeTextMode}
                onChange={(e) => setLargeTextMode(e.target.checked)}
                className="h-4 w-4 accent-brand-600"
              />
              Large readable text mode (recommended for senior citizens)
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={notifications.budgetAlerts}
                onChange={(e) =>
                  setNotifications((prev) => ({ ...prev, budgetAlerts: e.target.checked }))
                }
                className="h-4 w-4 accent-brand-600"
              />
              Budget limit alerts
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={notifications.billReminders}
                onChange={(e) =>
                  setNotifications((prev) => ({ ...prev, billReminders: e.target.checked }))
                }
                className="h-4 w-4 accent-brand-600"
              />
              Recurring bill reminders
            </label>
          </div>

          <button type="submit" className="pb-btn-primary">
            Save Profile Settings
          </button>
        </form>

        {/* Export & Backup Restore */}
        <div className="pb-card p-6 space-y-4">
          <h2 className="text-lg font-bold">Personal Data Export & Backup Restore</h2>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Export all your data as portable JSON or restore from a PaisaBachao V1/V2 backup file.
          </p>
          <div className="flex flex-wrap gap-3">
            <button type="button" onClick={exportAllPersonalData} className="pb-btn-secondary">
              <Download className="h-4 w-4" /> Export Personal Data (JSON)
            </button>
            <label className="pb-btn-secondary cursor-pointer">
              <Upload className="h-4 w-4" /> Restore Backup JSON
              <input
                type="file"
                accept="application/json"
                className="hidden"
                onChange={(e) => handleImportFile(e.target.files?.[0])}
              />
            </label>
            <button
              type="button"
              onClick={() => navigate('/app/onboarding')}
              className="pb-btn-secondary"
            >
              <RotateCcw className="h-4 w-4" /> Re-open Onboarding Wizard
            </button>
          </div>
        </div>

        {/* Account Deletion */}
        <div className="pb-card border-red-200 p-6 space-y-3 dark:border-red-900">
          <h2 className="text-lg font-bold text-red-700 dark:text-red-400">
            {user ? 'Delete Account Permanently' : 'Clear Local Guest Data'}
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            {user
              ? 'Permanently deletes your Supabase account, profile, expenses, shopping lists, and privately saved bill images.'
              : 'Clears your PaisaBachao V2 Guest session data from this browser.'}
          </p>
          <button
            type="button"
            onClick={() => setConfirmDeleteOpen(true)}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700"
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
