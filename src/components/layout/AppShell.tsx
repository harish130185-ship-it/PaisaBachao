import React, { useMemo, useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import {
  Bell,
  Camera,
  ChevronLeft,
  ChevronRight,
  Download,
  Heart,
  Home,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Percent,
  ReceiptIndianRupee,
  Scale,
  Search,
  Settings,
  ShoppingBasket,
  Smartphone,
  Sun,
  User,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useData } from '@/context/DataContext';
import { useTheme } from '@/context/ThemeContext';
import { currentMonthPrefix, formatMoney, todayIso } from '@/lib/format';
import { t, type TranslationKey } from '@/lib/i18n';
import { usePwaInstall } from '@/lib/pwaInstall';
import type { LanguageCode } from '@/types/domain';

interface NavEntry {
  to: string;
  key: TranslationKey;
  icon: React.ComponentType<{ className?: string }>;
  end?: boolean;
}

const NAV_ITEMS: NavEntry[] = [
  { to: '/app', key: 'dashboard', icon: LayoutDashboard, end: true },
  { to: '/app/expenses', key: 'expenses', icon: ReceiptIndianRupee },
  { to: '/app/grocery', key: 'grocery', icon: ShoppingBasket },
  { to: '/app/compare', key: 'compare', icon: Scale },
  { to: '/app/scanner', key: 'scanner', icon: Camera },
  { to: '/app/recharge', key: 'recharge', icon: Smartphone },
  { to: '/app/offers', key: 'offers', icon: Percent },
  { to: '/app/wishlist', key: 'wishlist', icon: Heart },
  { to: '/app/family', key: 'family', icon: Users },
  { to: '/app/settings', key: 'settings', icon: Settings },
];

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, isGuest, signOut } = useAuth();
  const {
    data,
    hasPendingV1Migration,
    migrateV1Now,
    dismissV1Migration,
    updateProfile,
  } = useData();
  const { resolvedTheme, toggleTheme } = useTheme();
  const { canInstall, promptInstall } = usePwaInstall();
  const navigate = useNavigate();

  const [collapsed, setCollapsed] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);

  const lang = data.profile.preferredLanguage;
  const currency = data.profile.currency;

  const notifications = useMemo(() => {
    const alerts: Array<{ id: string; title: string; detail: string; to: string }> = [];
    const month = currentMonthPrefix();
    const monthlyExpenses = data.expenses.filter((e) => e.date.startsWith(month));
    const totalSpent = monthlyExpenses.reduce((s, e) => s + e.amount, 0);

    if (data.profile.monthlyBudget > 0 && totalSpent > data.profile.monthlyBudget) {
      alerts.push({
        id: 'budget-over',
        title: 'Monthly budget exceeded',
        detail: `Spent ${formatMoney(totalSpent, currency)} vs budget ${formatMoney(data.profile.monthlyBudget, currency)}.`,
        to: '/app/expenses',
      });
    } else if (data.profile.monthlyBudget > 0 && totalSpent >= data.profile.monthlyBudget * 0.85) {
      alerts.push({
        id: 'budget-near',
        title: 'Approaching monthly budget limit',
        detail: `${Math.round((totalSpent / data.profile.monthlyBudget) * 100)}% of budget used.`,
        to: '/app/expenses',
      });
    }

    for (const cat of data.categories) {
      if (!cat.monthlyLimit) continue;
      const catSpent = monthlyExpenses
        .filter((e) => e.category === cat.name)
        .reduce((s, e) => s + e.amount, 0);
      if (catSpent > cat.monthlyLimit) {
        alerts.push({
          id: `cat-${cat.id}`,
          title: `${cat.name} limit exceeded`,
          detail: `${formatMoney(catSpent, currency)} / ${formatMoney(cat.monthlyLimit, currency)}`,
          to: '/app/expenses',
        });
      }
    }

    for (const w of data.wishlist) {
      if (!w.isPaused && w.currentPrice <= w.targetPrice) {
        alerts.push({
          id: `wish-${w.id}`,
          title: `Target price reached: ${w.name}`,
          detail: `Observed ${formatMoney(w.currentPrice, currency)} <= target ${formatMoney(w.targetPrice, currency)}`,
          to: '/app/wishlist',
        });
      }
    }

    const today = todayIso();
    for (const e of data.expenses) {
      if (e.isRecurring && e.nextDueDate && e.nextDueDate >= today) {
        const diffDays = Math.ceil(
          (new Date(e.nextDueDate).getTime() - new Date(today).getTime()) / (1000 * 60 * 60 * 24),
        );
        if (diffDays <= 7) {
          alerts.push({
            id: `bill-${e.id}`,
            title: `Upcoming recurring expense: ${e.description}`,
            detail: `Due ${e.nextDueDate} (${formatMoney(e.amount, currency)})`,
            to: '/app/expenses',
          });
        }
      }
    }

    return alerts;
  }, [data, currency]);

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const matches: Array<{ label: string; kind: string; to: string }> = [];

    for (const nav of NAV_ITEMS) {
      const label = t(lang, nav.key);
      if (label.toLowerCase().includes(q)) {
        matches.push({ label, kind: 'Section', to: nav.to });
      }
    }
    for (const e of data.expenses.slice(0, 50)) {
      if (e.description.toLowerCase().includes(q) || e.category.toLowerCase().includes(q)) {
        matches.push({
          label: `${e.description} (${formatMoney(e.amount, currency)})`,
          kind: 'Expense',
          to: '/app/expenses',
        });
      }
    }
    for (const it of data.shoppingItems) {
      if (it.name.toLowerCase().includes(q)) {
        matches.push({ label: it.name, kind: 'Grocery', to: '/app/grocery' });
      }
    }
    return matches.slice(0, 6);
  }, [searchQuery, data.expenses, data.shoppingItems, lang, currency]);

  return (
    <div
      className={`min-h-screen bg-[#f4f7f5] text-slate-900 dark:bg-slate-950 dark:text-slate-100 ${
        data.profile.largeTextMode ? 'text-[17px]' : ''
      }`}
    >
      {/* Fixed Header */}
      <header className="no-print fixed inset-x-0 top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-slate-200 bg-white/95 px-3 backdrop-blur sm:px-5 dark:border-slate-800 dark:bg-slate-900/95">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="hidden h-10 w-10 items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100 lg:inline-flex dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            {collapsed ? <ChevronRight className="h-5 w-5" /> : <ChevronLeft className="h-5 w-5" />}
          </button>

          <Link to="/" className="flex items-center gap-2">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-600 text-lg font-bold text-white">
              ₹
            </span>
            <div className="hidden sm:block leading-tight">
              <div className="text-base font-bold text-slate-900 dark:text-white">PaisaBachao</div>
              <div className="text-[11px] text-brand-700 dark:text-brand-300">{t(lang, 'tagline')}</div>
            </div>
          </Link>
        </div>

        {/* Search */}
        <div className="relative flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search expenses, grocery, sections..."
            aria-label="Search app"
            className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
          {searchResults.length > 0 ? (
            <div className="pb-card absolute left-0 right-0 top-12 z-40 divide-y divide-slate-100 overflow-hidden shadow-xl dark:divide-slate-800">
              {searchResults.map((res, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    navigate(res.to);
                  }}
                  className="flex w-full items-center justify-between px-4 py-2.5 text-left text-sm hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <span className="truncate font-medium">{res.label}</span>
                  <span className="ml-2 shrink-0 rounded-md bg-brand-50 px-2 py-0.5 text-xs text-brand-700 dark:bg-brand-900/40 dark:text-brand-300">
                    {res.kind}
                  </span>
                </button>
              ))}
            </div>
          ) : null}
        </div>

        {/* Right controls */}
        <div className="flex items-center gap-1.5 sm:gap-2">
          {canInstall ? (
            <button
              type="button"
              onClick={promptInstall}
              className="hidden sm:inline-flex items-center gap-1.5 rounded-xl border border-brand-200 bg-brand-50 px-3 py-2 text-xs font-semibold text-brand-700 hover:bg-brand-100 dark:border-brand-800 dark:bg-brand-950 dark:text-brand-300"
            >
              <Download className="h-3.5 w-3.5" />
              Install
            </button>
          ) : null}

          <select
            aria-label="Language"
            value={lang}
            onChange={(e) => updateProfile({ preferredLanguage: e.target.value as LanguageCode })}
            className="hidden sm:block h-10 rounded-xl border border-slate-200 bg-white px-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-900"
          >
            <option value="en">EN</option>
            <option value="hi">हिंदी</option>
            <option value="hg">Hinglish</option>
          </select>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Toggle theme"
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            {resolvedTheme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>

          {/* Notifications */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setNotifOpen((v) => !v);
                setProfileOpen(false);
              }}
              aria-label="Notifications"
              className="relative flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Bell className="h-4 w-4" />
              {notifications.length > 0 ? (
                <span className="absolute -right-1 -top-1 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-amber-500 px-1 text-[10px] font-bold text-white">
                  {notifications.length}
                </span>
              ) : null}
            </button>

            {notifOpen ? (
              <div className="pb-card absolute right-0 top-12 z-40 w-80 p-3 shadow-xl">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-sm font-semibold">Alerts & Reminders</span>
                  <button
                    type="button"
                    onClick={() => setNotifOpen(false)}
                    className="rounded-lg p-1 text-slate-400 hover:text-slate-700"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                {notifications.length === 0 ? (
                  <p className="py-4 text-center text-xs text-slate-500">
                    All caught up! No budget overruns or due bills.
                  </p>
                ) : (
                  <div className="max-h-72 space-y-2 overflow-y-auto">
                    {notifications.map((n) => (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => {
                          setNotifOpen(false);
                          navigate(n.to);
                        }}
                        className="block w-full rounded-xl border border-slate-100 p-2.5 text-left hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800"
                      >
                        <div className="text-xs font-semibold text-slate-900 dark:text-white">{n.title}</div>
                        <div className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">{n.detail}</div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : null}
          </div>

          {/* Profile */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setProfileOpen((v) => !v);
                setNotifOpen(false);
              }}
              aria-label="Profile menu"
              className="flex h-10 items-center gap-2 rounded-xl border border-slate-200 px-2.5 text-sm font-medium hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
            >
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-brand-600 text-xs font-bold text-white">
                {(data.profile.name || 'P').charAt(0).toUpperCase()}
              </span>
              <span className="hidden md:inline max-w-[110px] truncate">
                {user ? data.profile.name : t(lang, 'guestMode')}
              </span>
            </button>

            {profileOpen ? (
              <div className="pb-card absolute right-0 top-12 z-40 w-64 p-2 shadow-xl">
                <div className="border-b border-slate-100 px-3 py-2 dark:border-slate-800">
                  <div className="truncate text-sm font-semibold">{data.profile.name}</div>
                  <div className="truncate text-xs text-slate-500">
                    {user?.email || (isGuest ? 'Local Guest Session' : '')}
                  </div>
                </div>
                <div className="py-1 text-sm">
                  <Link
                    to="/app/settings"
                    onClick={() => setProfileOpen(false)}
                    className="flex items-center gap-2 rounded-xl px-3 py-2 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <User className="h-4 w-4" />
                    Profile & Settings
                  </Link>
                  <Link
                    to="/app/onboarding"
                    onClick={() => setProfileOpen(false)}
                    className="flex items-center gap-2 rounded-xl px-3 py-2 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <Home className="h-4 w-4" />
                    Preferences Wizard
                  </Link>
                  <Link
                    to="/"
                    onClick={() => setProfileOpen(false)}
                    className="flex items-center gap-2 rounded-xl px-3 py-2 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <LayoutDashboard className="h-4 w-4" />
                    Public Website
                  </Link>
                  {!user ? (
                    <Link
                      to="/register"
                      onClick={() => setProfileOpen(false)}
                      className="flex items-center gap-2 rounded-xl px-3 py-2 font-medium text-brand-700 hover:bg-brand-50 dark:text-brand-300 dark:hover:bg-brand-950"
                    >
                      <User className="h-4 w-4" />
                      Create Cloud Account
                    </Link>
                  ) : null}
                  <button
                    type="button"
                    onClick={async () => {
                      setProfileOpen(false);
                      await signOut();
                      navigate('/');
                    }}
                    className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                  >
                    <LogOut className="h-4 w-4" />
                    {t(lang, 'logout')}
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </header>

      {/* Collapsible Desktop Sidebar */}
      <aside
        className={`no-print fixed bottom-0 left-0 top-16 z-20 hidden border-r border-slate-200 bg-white transition-all duration-200 lg:flex lg:flex-col dark:border-slate-800 dark:bg-slate-900 ${
          collapsed ? 'w-20' : 'w-64'
        }`}
      >
        <nav className="flex-1 space-y-1 overflow-y-auto p-3">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                title={t(lang, item.key)}
                className={({ isActive }) =>
                  `flex min-h-[44px] items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${
                    isActive
                      ? 'bg-brand-600 text-white shadow-sm'
                      : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`
                }
              >
                <Icon className="h-5 w-5 shrink-0" />
                {!collapsed ? <span className="truncate">{t(lang, item.key)}</span> : null}
              </NavLink>
            );
          })}
        </nav>

        {!collapsed ? (
          <div className="border-t border-slate-200 p-3 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
            {user ? 'Synced with Supabase Cloud' : 'Guest Mode: stored on this device'}
          </div>
        ) : null}
      </aside>

      {/* Main Content Area */}
      <main
        className={`pt-16 pb-24 lg:pb-10 transition-all duration-200 ${
          collapsed ? 'lg:pl-20' : 'lg:pl-64'
        }`}
      >
        <div className="mx-auto max-w-7xl p-4 sm:p-6 space-y-5">
          {hasPendingV1Migration ? (
            <div className="no-print flex flex-col gap-3 rounded-2xl border border-brand-200 bg-brand-50 p-4 sm:flex-row sm:items-center sm:justify-between dark:border-brand-800 dark:bg-brand-950/60">
              <div>
                <div className="text-sm font-bold text-brand-900 dark:text-brand-100">
                  Existing PaisaBachao V1 LocalStorage data detected
                </div>
                <p className="text-xs text-brand-800 dark:text-brand-300">
                  Import your saved budget, expenses, grocery items, quotes, offers, and recharge plans safely. A backup of your V1 data will remain preserved.
                </p>
              </div>
              <div className="flex shrink-0 gap-2">
                <button type="button" onClick={migrateV1Now} className="pb-btn-primary text-xs">
                  Migrate V1 Data
                </button>
                <button type="button" onClick={dismissV1Migration} className="pb-btn-secondary text-xs">
                  Skip
                </button>
              </div>
            </div>
          ) : null}

          {children}
        </div>
      </main>

      {/* Mobile Bottom Navigation */}
      <nav className="no-print fixed inset-x-0 bottom-0 z-30 flex h-16 items-center justify-around border-t border-slate-200 bg-white/95 px-1 backdrop-blur lg:hidden dark:border-slate-800 dark:bg-slate-900/95">
        {NAV_ITEMS.slice(0, 4).map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `flex flex-1 flex-col items-center justify-center gap-0.5 py-1 text-[11px] font-medium ${
                  isActive ? 'text-brand-700 dark:text-brand-300' : 'text-slate-500 dark:text-slate-400'
                }`
              }
            >
              <Icon className="h-5 w-5" />
              <span className="truncate max-w-[70px]">{t(lang, item.key)}</span>
            </NavLink>
          );
        })}
        <button
          type="button"
          onClick={() => setMobileMoreOpen(true)}
          className="flex flex-1 flex-col items-center justify-center gap-0.5 py-1 text-[11px] font-medium text-slate-500 dark:text-slate-400"
        >
          <Menu className="h-5 w-5" />
          <span>More</span>
        </button>
      </nav>

      {/* Mobile More Drawer */}
      {mobileMoreOpen ? (
        <div className="no-print fixed inset-0 z-50 bg-slate-950/60 lg:hidden">
          <div className="absolute inset-x-0 bottom-0 rounded-t-3xl bg-white p-5 dark:bg-slate-900">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-bold">All PaisaBachao Tools</h2>
              <button
                type="button"
                onClick={() => setMobileMoreOpen(false)}
                aria-label="Close tools menu"
                className="rounded-xl p-2 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {NAV_ITEMS.slice(4).map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    onClick={() => setMobileMoreOpen(false)}
                    className={({ isActive }) =>
                      `flex items-center gap-2.5 rounded-xl border p-3 text-sm font-medium ${
                        isActive
                          ? 'border-brand-600 bg-brand-50 text-brand-800 dark:bg-brand-950 dark:text-brand-200'
                          : 'border-slate-200 dark:border-slate-800'
                      }`
                    }
                  >
                    <Icon className="h-5 w-5 shrink-0" />
                    <span className="truncate">{t(lang, item.key)}</span>
                  </NavLink>
                );
              })}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
};
