import React, { useMemo, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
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
  RotateCw,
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

const DESKTOP_NAV_ITEMS: NavEntry[] = [
  { to: '/app', key: 'dashboard', icon: Home, end: true },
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

const MORE_DRAWER_ITEMS: NavEntry[] = [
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
    cloudLoadError,
    retryCloudLoad,
    hasPendingV1Migration,
    migrateV1Now,
    dismissV1Migration,
    updateProfile,
  } = useData();
  const { resolvedTheme, toggleTheme } = useTheme();
  const { canInstall, promptInstall } = usePwaInstall();
  const navigate = useNavigate();
  const location = useLocation();

  const [collapsed, setCollapsed] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);

  const lang = data.profile.preferredLanguage;
  const currency = data.profile.currency;

  const isMoreRouteActive = useMemo(
    () =>
      ['/app/compare', '/app/scanner', '/app/recharge', '/app/offers', '/app/wishlist', '/app/family', '/app/settings'].some(
        (prefix) => location.pathname.startsWith(prefix),
      ),
    [location.pathname],
  );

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

    for (const nav of DESKTOP_NAV_ITEMS) {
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
      className={`min-h-screen bg-[#f5f7f6] text-slate-900 dark:bg-slate-950 dark:text-slate-100 ${
        data.profile.largeTextMode ? 'text-[17px]' : ''
      }`}
    >
      {/* Fixed Header */}
      <header className="no-print fixed inset-x-0 top-0 z-30 flex h-16 items-center justify-between gap-2 border-b border-slate-200/80 bg-white/95 px-3 backdrop-blur sm:px-5 dark:border-slate-800 dark:bg-slate-900/95">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="hidden h-11 w-11 items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100 lg:inline-flex dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            {collapsed ? <ChevronRight className="h-5 w-5" /> : <ChevronLeft className="h-5 w-5" />}
          </button>

          <Link to="/app" className="flex items-center gap-2.5 min-w-0">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-600 text-lg font-bold text-white shadow-sm">
              ₹
            </span>
            <div className="min-w-0 leading-tight">
              <div className="truncate text-base font-bold tracking-tight text-slate-900 dark:text-white">
                PaisaBachao
              </div>
              <div className="hidden sm:block truncate text-[11px] font-medium text-brand-700 dark:text-brand-300">
                {t(lang, 'tagline')}
              </div>
            </div>
          </Link>
        </div>

        {/* Desktop Search */}
        <div className="relative hidden md:block flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t(lang, 'searchPlaceholder')}
            aria-label="Search app"
            className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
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
                  className="flex min-h-[44px] w-full items-center justify-between px-4 py-2.5 text-left text-sm hover:bg-slate-50 dark:hover:bg-slate-800"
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

        {/* Right controls — all >= 44px tap targets, zero mobile cramping */}
        <div className="flex items-center gap-1.5 shrink-0">
          {canInstall ? (
            <button
              type="button"
              onClick={promptInstall}
              className="hidden sm:inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-brand-200 bg-brand-50 px-3 py-2 text-xs font-semibold text-brand-700 hover:bg-brand-100 dark:border-brand-800 dark:bg-brand-950 dark:text-brand-300"
            >
              <Download className="h-3.5 w-3.5" />
              {t(lang, 'installApp')}
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => {
              const order: LanguageCode[] = ['en', 'hi', 'hg'];
              const nextLang = order[(order.indexOf(lang) + 1) % order.length];
              void updateProfile({ preferredLanguage: nextLang });
            }}
            aria-label="Switch language"
            title="Switch language (English / हिंदी / Hinglish)"
            className="flex h-11 min-w-[44px] items-center justify-center rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50 sm:hidden dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            {lang === 'hi' ? 'हिं' : lang === 'hg' ? 'HG' : 'EN'}
          </button>

          <select
            aria-label="Language"
            value={lang}
            onChange={(e) => {
              void updateProfile({ preferredLanguage: e.target.value as LanguageCode });
            }}
            className="hidden sm:block h-11 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <option value="en">EN</option>
            <option value="hi">हिंदी</option>
            <option value="hg">Hinglish</option>
          </select>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Toggle theme"
            className="hidden sm:flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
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
              className="relative flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Bell className="h-4 w-4" />
              {notifications.length > 0 ? (
                <span className="absolute -right-1 -top-1 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-amber-500 px-1 text-[10px] font-bold text-white">
                  {notifications.length}
                </span>
              ) : null}
            </button>

            {notifOpen ? (
              <div className="pb-card fixed left-3 right-3 top-[68px] z-40 p-3 shadow-xl sm:absolute sm:left-auto sm:right-0 sm:top-12 sm:w-80">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-sm font-semibold">Alerts & Reminders</span>
                  <button
                    type="button"
                    onClick={() => setNotifOpen(false)}
                    aria-label="Close notifications"
                    className="flex h-11 w-11 items-center justify-center rounded-lg text-slate-400 hover:text-slate-700"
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
                        className="block min-h-[44px] w-full rounded-xl border border-slate-100 p-2.5 text-left hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800"
                      >
                        <div className="text-xs font-semibold text-slate-900 dark:text-white">
                          {n.title}
                        </div>
                        <div className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                          {n.detail}
                        </div>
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
              className="flex h-11 min-w-[44px] items-center justify-center gap-2 rounded-xl border border-slate-200 px-2.5 text-sm font-medium hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
            >
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-brand-600 text-xs font-bold text-white">
                {(data.profile.name || 'P').charAt(0).toUpperCase()}
              </span>
              <span className="hidden md:inline max-w-[110px] truncate">
                {user ? data.profile.name : t(lang, 'guestMode')}
              </span>
            </button>

            {profileOpen ? (
              <div className="pb-card fixed left-3 right-3 top-[68px] z-40 p-2 shadow-xl sm:absolute sm:left-auto sm:right-0 sm:top-12 sm:w-64">
                <div className="border-b border-slate-100 px-3 py-2 dark:border-slate-800">
                  <div className="truncate text-sm font-semibold">{data.profile.name}</div>
                  <div className="truncate text-xs text-slate-500">
                    {user?.email || (isGuest ? t(lang, 'guestLocalNote') : '')}
                  </div>
                </div>
                <div className="py-1 text-sm">
                  <Link
                    to="/app/settings"
                    onClick={() => setProfileOpen(false)}
                    className="flex min-h-[44px] items-center gap-2 rounded-xl px-3 py-2 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <User className="h-4 w-4" />
                    {t(lang, 'settings')}
                  </Link>
                  <Link
                    to="/app/onboarding"
                    onClick={() => setProfileOpen(false)}
                    className="flex min-h-[44px] items-center gap-2 rounded-xl px-3 py-2 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <Home className="h-4 w-4" />
                    Preferences Wizard
                  </Link>
                  <Link
                    to="/"
                    onClick={() => setProfileOpen(false)}
                    className="flex min-h-[44px] items-center gap-2 rounded-xl px-3 py-2 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <LayoutDashboard className="h-4 w-4" />
                    Public Website
                  </Link>
                  {!user ? (
                    <Link
                      to="/register"
                      onClick={() => setProfileOpen(false)}
                      className="flex min-h-[44px] items-center gap-2 rounded-xl px-3 py-2 font-medium text-brand-700 hover:bg-brand-50 dark:text-brand-300 dark:hover:bg-brand-950"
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
                    className="flex min-h-[44px] w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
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
        className={`no-print fixed bottom-0 left-0 top-16 z-20 hidden border-r border-slate-200 bg-white lg:flex lg:flex-col dark:border-slate-800 dark:bg-slate-900 ${
          collapsed ? 'w-20' : 'w-64'
        }`}
      >
        <nav className="flex-1 space-y-1 overflow-y-auto p-3">
          {DESKTOP_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                title={t(lang, item.key)}
                className={({ isActive }) =>
                  `flex min-h-[44px] items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors ${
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
            {user ? t(lang, 'cloudSynced') : t(lang, 'guestLocalNote')}
          </div>
        ) : null}
      </aside>

      {/* Main Content Area */}
      <main
        className={`pt-16 pb-24 lg:pb-10 ${
          collapsed ? 'lg:pl-20' : 'lg:pl-64'
        }`}
      >
        <div className="mx-auto max-w-5xl px-3.5 py-4 sm:px-6 sm:py-6 space-y-5">
          {cloudLoadError ? (
            <div className="no-print flex flex-col gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-950 sm:flex-row sm:items-center sm:justify-between dark:border-red-900 dark:bg-red-950/60 dark:text-red-100">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-600 dark:text-red-400" />
                <div>
                  <div className="font-bold">Cloud sync error</div>
                  <p className="text-xs opacity-90">{cloudLoadError}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void retryCloudLoad()}
                className="pb-btn-secondary shrink-0 border-red-300 text-xs text-red-800 dark:border-red-700 dark:text-red-100"
              >
                <RotateCw className="h-3.5 w-3.5" />
                {t(lang, 'retry')}
              </button>
            </div>
          ) : null}

          {hasPendingV1Migration ? (
            <div className="no-print flex flex-col gap-3 rounded-2xl border border-brand-200 bg-brand-50 p-4 sm:flex-row sm:items-center sm:justify-between dark:border-brand-800 dark:bg-brand-950/60">
              <div>
                <div className="text-sm font-bold text-brand-900 dark:text-brand-100">
                  Existing PaisaBachao V1 LocalStorage data detected
                </div>
                <p className="text-xs text-brand-800 dark:text-brand-300">
                  Import your saved budget, expenses, grocery items, quotes, offers, and recharge plans safely. Your V1 backup remains preserved.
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

      {/* Mobile Bottom Navigation — strictly 4 tabs: Home | Kharcha | Grocery | More */}
      <nav
        aria-label="Mobile navigation"
        className="no-print fixed inset-x-0 bottom-0 z-30 grid h-16 grid-cols-4 border-t border-slate-200 bg-white/95 px-1 backdrop-blur lg:hidden dark:border-slate-800 dark:bg-slate-900/95"
      >
        <NavLink
          to="/app"
          end
          className={({ isActive }) =>
            `flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-xs font-semibold ${
              isActive
                ? 'text-brand-600 dark:text-brand-400'
                : 'text-slate-500 dark:text-slate-400'
            }`
          }
        >
          <Home className="h-5 w-5" />
          <span>{t(lang, 'homeTab')}</span>
        </NavLink>

        <NavLink
          to="/app/expenses"
          className={({ isActive }) =>
            `flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-xs font-semibold ${
              isActive
                ? 'text-brand-600 dark:text-brand-400'
                : 'text-slate-500 dark:text-slate-400'
            }`
          }
        >
          <ReceiptIndianRupee className="h-5 w-5" />
          <span>{t(lang, 'expensesTab')}</span>
        </NavLink>

        <NavLink
          to="/app/grocery"
          className={({ isActive }) =>
            `flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-xs font-semibold ${
              isActive
                ? 'text-brand-600 dark:text-brand-400'
                : 'text-slate-500 dark:text-slate-400'
            }`
          }
        >
          <ShoppingBasket className="h-5 w-5" />
          <span>{t(lang, 'groceryTab')}</span>
        </NavLink>

        <button
          type="button"
          onClick={() => setMobileMoreOpen(true)}
          aria-label={t(lang, 'moreTab')}
          className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-xs font-semibold ${
            mobileMoreOpen || isMoreRouteActive
              ? 'text-brand-600 dark:text-brand-400'
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <Menu className="h-5 w-5" />
          <span>{t(lang, 'moreTab')}</span>
        </button>
      </nav>

      {/* Mobile More Drawer */}
      {mobileMoreOpen ? (
        <div
          className="no-print fixed inset-0 z-50 bg-slate-950/60 lg:hidden"
          onClick={() => setMobileMoreOpen(false)}
        >
          <div
            className="absolute inset-x-0 bottom-0 max-h-[85vh] overflow-y-auto rounded-t-3xl bg-white p-5 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-bold">{t(lang, 'allToolsTitle')}</h2>
              <button
                type="button"
                onClick={() => setMobileMoreOpen(false)}
                aria-label="Close tools menu"
                className="flex h-11 w-11 items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {MORE_DRAWER_ITEMS.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    onClick={() => setMobileMoreOpen(false)}
                    className={({ isActive }) =>
                      `flex min-h-[52px] items-center gap-2.5 rounded-2xl border p-3 text-sm font-medium ${
                        isActive
                          ? 'border-brand-600 bg-brand-50 text-brand-800 dark:bg-brand-950 dark:text-brand-200'
                          : 'border-slate-200 text-slate-800 dark:border-slate-800 dark:text-slate-200'
                      }`
                    }
                  >
                    <Icon className="h-5 w-5 shrink-0 text-brand-600 dark:text-brand-400" />
                    <span className="leading-snug">{t(lang, item.key)}</span>
                  </NavLink>
                );
              })}
            </div>

            <div className="mt-4 space-y-3 border-t border-slate-100 pt-4 text-xs text-slate-500 dark:border-slate-800">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  {(['en', 'hi', 'hg'] as const).map((code) => (
                    <button
                      key={code}
                      type="button"
                      onClick={() => void updateProfile({ preferredLanguage: code })}
                      className={`min-h-[44px] rounded-xl border px-3 text-xs font-semibold ${
                        lang === code
                          ? 'border-brand-600 bg-brand-600 text-white'
                          : 'border-slate-200 text-slate-700 dark:border-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {code === 'en' ? 'EN' : code === 'hi' ? 'हिंदी' : 'Hinglish'}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={toggleTheme}
                  aria-label="Toggle theme"
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200"
                >
                  {resolvedTheme === 'dark' ? (
                    <>
                      <Sun className="h-4 w-4" /> Light
                    </>
                  ) : (
                    <>
                      <Moon className="h-4 w-4" /> Dark
                    </>
                  )}
                </button>
              </div>
              <div className="flex items-center justify-between">
                <span>{user ? t(lang, 'cloudSynced') : t(lang, 'guestLocalNote')}</span>
                {canInstall ? (
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMoreOpen(false);
                      void promptInstall();
                    }}
                    className="pb-btn-secondary min-h-[44px] px-3 text-xs"
                  >
                    <Download className="h-3.5 w-3.5" />
                    {t(lang, 'installApp')}
                  </button>
                ) : null}
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
};
