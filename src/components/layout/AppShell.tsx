import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeftRight,
  BarChart3,
  Bell,
  CalendarClock,
  Camera,
  ChevronLeft,
  ChevronRight,
  Cloud,
  CloudOff,
  Download,
  Eye,
  Heart,
  HelpCircle,
  Home,
  LayoutGrid,
  LogOut,
  Mic,
  Moon,
  Percent,
  PiggyBank,
  Plus,
  ReceiptIndianRupee,
  RefreshCw,
  RotateCw,
  Scale,
  Search,
  Settings,
  ShieldCheck,
  ShoppingBasket,
  Smartphone,
  Sun,
  Target,
  TrendingUp,
  User,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useBranding } from '@/context/BrandingContext';
import { useData } from '@/context/DataContext';
import { useTheme } from '@/context/ThemeContext';
import { BrandLogo, PoweredByBadge } from '@/components/common/BrandLogo';
import { QuickExpenseSheet } from '@/components/expenses/QuickExpenseSheet';
import { VoiceEntrySheet } from '@/components/voice/VoiceEntrySheet';
import { useAccessibleDialog } from '@/components/common/useAccessibleDialog';
import {
  computeAnchoredMenuPosition,
  computeVisibleViewportBounds,
} from '@/lib/viewportDialog';
import { loadReviewDrafts } from '@/lib/reviewTransactionsStore';
import { currentMonthPrefix, formatMoney, todayIso } from '@/lib/format';
import { getHtmlLangTag, t, type TranslationKey } from '@/lib/i18n';
import { usePwaInstall } from '@/lib/pwaInstall';
import { resolveAccountDisplayName } from '@/lib/storageRepository';
import type { LanguageCode } from '@/types/domain';

interface NavEntry {
  to: string;
  key: TranslationKey;
  icon: React.ComponentType<{ className?: string }>;
  end?: boolean;
}

const SIDEBAR_GROUPS: Array<{ titleKey: TranslationKey; items: NavEntry[] }> = [
  {
    titleKey: 'groupMyMoney',
    items: [
      { to: '/app', key: 'dashboard', icon: Home, end: true },
      { to: '/app/expenses', key: 'expenses', icon: ReceiptIndianRupee },
      { to: '/app/accounts', key: 'accountsUdhar', icon: Wallet },
      { to: '/app/goals', key: 'goals', icon: Target },
      { to: '/app/reports', key: 'reports', icon: BarChart3 },
      { to: '/app/bills', key: 'bills', icon: CalendarClock },
    ],
  },
  {
    titleKey: 'groupSmartShopping',
    items: [
      { to: '/app/grocery', key: 'grocery', icon: ShoppingBasket },
      { to: '/app/compare', key: 'compare', icon: Scale },
      { to: '/app/scanner', key: 'scanner', icon: Camera },
      { to: '/app/recharge', key: 'recharge', icon: Smartphone },
      { to: '/app/offers', key: 'offers', icon: Percent },
      { to: '/app/wishlist', key: 'wishlist', icon: Heart },
    ],
  },
  {
    titleKey: 'groupFamily',
    items: [{ to: '/app/family', key: 'family', icon: Users }],
  },
  {
    titleKey: 'groupSettings',
    items: [
      { to: '/app/settings', key: 'settings', icon: Settings },
      { to: '/app/help', key: 'helpSupport', icon: HelpCircle },
    ],
  },
];

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, isGuest, signOut } = useAuth();
  const { brand } = useBranding();
  const {
    data,
    cloudLoadError,
    retryCloudLoad,
    isOnline,
    pendingSyncCount,
    offlineSyncState,
    retryOfflineSync,
    refreshCloudData,
    hasPendingV1Migration,
    guestMigrationPreview,
    applyGuestToAccountMigration,
    dismissGuestToAccountMigration,
    v4LocalImportPreview,
    applyV4LocalImport,
    dismissV4LocalImport,
    exportV4LocalBackup,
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
  const [addMenuAnchor, setAddMenuAnchor] = useState<'header' | 'fab' | 'mobile' | null>(null);
  const [desktopMenuPos, setDesktopMenuPos] = useState<{
    top: number;
    left: number;
    maxHeight: number;
  } | null>(null);
  const [voiceSheetOpen, setVoiceSheetOpen] = useState(false);
  const [quickSheetMode, setQuickSheetMode] = useState<'expense' | 'income' | 'nl' | 'transfer' | null>(null);
  const [pendingReviewCount, setPendingReviewCount] = useState(0);
  const headerAddBtnRef = useRef<HTMLButtonElement | null>(null);
  const fabAddBtnRef = useRef<HTMLButtonElement | null>(null);
  const desktopAddMenuRef = useRef<HTMLDivElement | null>(null);
  const addSheetRef = useRef<HTMLDivElement | null>(null);
  const mobileMoreRef = useRef<HTMLDivElement | null>(null);

  const isDesktopAddMenuOpen = addMenuAnchor === 'header' || addMenuAnchor === 'fab';

  const { maxHeightPx: addSheetMaxHeightPx, backdropStyle: addSheetBackdropStyle } =
    useAccessibleDialog({
      open: addMenuAnchor === 'mobile',
      dialogRef: addSheetRef,
      focusContainerFirst: true,
      onClose: () => setAddMenuAnchor(null),
    });

  useAccessibleDialog({
    open: mobileMoreOpen,
    dialogRef: mobileMoreRef,
    onClose: () => setMobileMoreOpen(false),
  });

  const updateDesktopAddMenuPosition = useCallback(() => {
    if (addMenuAnchor !== 'header' && addMenuAnchor !== 'fab') return;
    if (typeof window === 'undefined') return;
    if (window.innerWidth < 1024 && addMenuAnchor === 'fab') {
      setAddMenuAnchor(null);
      return;
    }
    const anchorEl = addMenuAnchor === 'header' ? headerAddBtnRef.current : fabAddBtnRef.current;
    if (!anchorEl) return;
    const anchorRect = anchorEl.getBoundingClientRect();
    const bounds = computeVisibleViewportBounds({
      visualViewport: window.visualViewport,
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
    });
    const menuEl = desktopAddMenuRef.current;
    const menuWidth = menuEl?.offsetWidth || 248;
    const menuHeight = menuEl?.offsetHeight || 248;
    const pos = computeAnchoredMenuPosition({
      anchorRect: {
        top: anchorRect.top,
        bottom: anchorRect.bottom,
        left: anchorRect.left,
        right: anchorRect.right,
      },
      menuWidth,
      menuHeight,
      viewportWidth: bounds.width,
      viewportHeight: bounds.height,
      preferredPlacement: addMenuAnchor === 'fab' ? 'above' : 'below',
      gap: 8,
      margin: 8,
    });
    setDesktopMenuPos({
      top: pos.top + bounds.top,
      left: pos.left + bounds.left,
      maxHeight: pos.maxHeight,
    });
  }, [addMenuAnchor]);

  useLayoutEffect(() => {
    if (!isDesktopAddMenuOpen) {
      setDesktopMenuPos(null);
      return;
    }
    updateDesktopAddMenuPosition();
    const raf = requestAnimationFrame(() => {
      updateDesktopAddMenuPosition();
      desktopAddMenuRef.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(raf);
  }, [isDesktopAddMenuOpen, updateDesktopAddMenuPosition]);

  useEffect(() => {
    if (!isDesktopAddMenuOpen) return;
    const onViewportChange = () => updateDesktopAddMenuPosition();
    const getTrigger = () =>
      addMenuAnchor === 'header' ? headerAddBtnRef.current : fabAddBtnRef.current;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        const trigger = getTrigger();
        setAddMenuAnchor(null);
        requestAnimationFrame(() => trigger?.focus({ preventScroll: true }));
        return;
      }
      if (
        e.key === 'ArrowDown' ||
        e.key === 'ArrowUp' ||
        e.key === 'Home' ||
        e.key === 'End'
      ) {
        const menu = desktopAddMenuRef.current;
        if (!menu) return;
        const items = Array.from(menu.querySelectorAll<HTMLElement>('[role="menuitem"]'));
        if (!items.length) return;
        e.preventDefault();
        const curIdx = items.indexOf(document.activeElement as HTMLElement);
        let nextIdx = 0;
        if (e.key === 'Home') nextIdx = 0;
        else if (e.key === 'End') nextIdx = items.length - 1;
        else if (e.key === 'ArrowDown') nextIdx = curIdx >= 0 ? (curIdx + 1) % items.length : 0;
        else if (e.key === 'ArrowUp')
          nextIdx = curIdx >= 0 ? (curIdx - 1 + items.length) % items.length : items.length - 1;
        items[nextIdx]?.focus({ preventScroll: true });
      }
    };
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      const menu = desktopAddMenuRef.current;
      const trigger = getTrigger();
      if (target && (menu?.contains(target) || trigger?.contains(target))) {
        return;
      }
      setAddMenuAnchor(null);
      if (
        !(target instanceof HTMLElement && target.closest('button, a, input, select, textarea'))
      ) {
        requestAnimationFrame(() => trigger?.focus({ preventScroll: true }));
      }
    };
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('scroll', onViewportChange, true);
    window.visualViewport?.addEventListener('resize', onViewportChange);
    window.visualViewport?.addEventListener('scroll', onViewportChange);
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('mousedown', onMouseDown);
    return () => {
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('scroll', onViewportChange, true);
      window.visualViewport?.removeEventListener('resize', onViewportChange);
      window.visualViewport?.removeEventListener('scroll', onViewportChange);
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('mousedown', onMouseDown);
    };
  }, [isDesktopAddMenuOpen, addMenuAnchor, updateDesktopAddMenuPosition]);

  const scopeId = user?.id ?? (isGuest ? 'guest' : 'guest');

  // Track live pending review approvals count across foreground updates
  useEffect(() => {
    const refresh = () => setPendingReviewCount(loadReviewDrafts(scopeId).length);
    refresh();
    window.addEventListener('paisabachao-review-drafts-updated', refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener('paisabachao-review-drafts-updated', refresh);
      window.removeEventListener('storage', refresh);
    };
  }, [scopeId]);

  // Honor Android App Shortcuts / deep-link actions (?action=voice or ?action=add)
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const action = params.get('action');
    if (action === 'voice') {
      setVoiceSheetOpen(true);
      params.delete('action');
      navigate({ pathname: location.pathname, search: params.toString() ? `?${params.toString()}` : '' }, { replace: true });
    } else if (action === 'add') {
      setQuickSheetMode('expense');
      params.delete('action');
      navigate({ pathname: location.pathname, search: params.toString() ? `?${params.toString()}` : '' }, { replace: true });
    }
  }, [location.pathname, location.search, navigate]);

  const lang = data.profile.preferredLanguage;
  const currency = data.profile.currency;

  const userMeta = user?.user_metadata as
    | { full_name?: string; name?: string; avatar_url?: string; picture?: string }
    | undefined;
  const profileDisplayName = user
    ? resolveAccountDisplayName({
        profileName: data.profile.id === user.id ? data.profile.name : null,
        fullName: userMeta?.full_name,
        name: userMeta?.name,
        email: user.email,
      })
    : data.profile.name;
  const profileShortName = user
    ? profileDisplayName.trim().split(/\s+/)[0] || profileDisplayName
    : t(lang, 'guestMode');

  // Apply root accessibility, Easy Mode classes, and HTML document language reactively
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('pb-large-text', Boolean(data.profile.largeTextMode));
    root.classList.toggle('pb-high-contrast', Boolean(data.profile.highContrastMode));
    root.classList.toggle('pb-easy-mode', Boolean(data.profile.easyMode));
    root.lang = getHtmlLangTag(lang);
  }, [data.profile.largeTextMode, data.profile.highContrastMode, data.profile.easyMode, lang]);

  const isMoreRouteActive = useMemo(
    () =>
      [
        '/app/goals',
        '/app/bills',
        '/app/grocery',
        '/app/compare',
        '/app/scanner',
        '/app/recharge',
        '/app/offers',
        '/app/wishlist',
        '/app/family',
        '/app/settings',
        '/app/help',
      ].some((prefix) => location.pathname.startsWith(prefix)),
    [location.pathname],
  );

  const notifications = useMemo(() => {
    const alerts: Array<{ id: string; title: string; detail: string; to: string }> = [];
    const month = currentMonthPrefix(data.profile.timezone);
    const totalSpent = data.expenses
      .filter((e) => e.date.startsWith(month))
      .reduce((s, e) => {
        const txType = e.transactionType ?? 'expense';
        if (txType === 'refund') return s - e.amount;
        if (txType === 'expense') return s + e.amount;
        return s;
      }, 0);
    const netSpent = Math.max(0, Math.round(totalSpent * 100) / 100);

    if (data.profile.monthlyBudget > 0 && netSpent > data.profile.monthlyBudget) {
      alerts.push({
        id: 'budget-over',
        title: 'Monthly budget exceeded',
        detail: `Spent ${formatMoney(netSpent, currency)} vs budget ${formatMoney(data.profile.monthlyBudget, currency)}.`,
        to: '/app/expenses',
      });
    } else if (data.profile.monthlyBudget > 0 && netSpent >= data.profile.monthlyBudget * 0.85) {
      alerts.push({
        id: 'budget-near',
        title: 'Approaching monthly budget limit',
        detail: `${Math.round((netSpent / data.profile.monthlyBudget) * 100)}% of budget used.`,
        to: '/app/expenses',
      });
    }

    const today = todayIso(data.profile.timezone);
    for (const rem of data.billReminders) {
      if (rem.isPaid) continue;
      const diffDays = Math.ceil(
        (new Date(`${rem.dueDate}T12:00:00Z`).getTime() - new Date(`${today}T12:00:00Z`).getTime()) /
          (1000 * 60 * 60 * 24),
      );
      if (diffDays <= rem.reminderDaysBefore && diffDays >= -2) {
        alerts.push({
          id: `rem-${rem.id}`,
          title: `Bill due: ${rem.title}`,
          detail: `Due ${rem.dueDate} (${formatMoney(rem.amount, currency)})`,
          to: '/app/bills',
        });
      }
    }

    for (const w of data.wishlist) {
      if (!w.isPaused && w.currentPrice <= w.targetPrice) {
        alerts.push({
          id: `wish-${w.id}`,
          title: `Target price reached: ${w.name}`,
          detail: `${formatMoney(w.currentPrice, currency)} <= ${formatMoney(w.targetPrice, currency)}`,
          to: '/app/wishlist',
        });
      }
    }

    return alerts;
  }, [data, currency]);

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const matches: Array<{ label: string; kind: string; to: string }> = [];

    for (const grp of SIDEBAR_GROUPS) {
      for (const nav of grp.items) {
        const label = t(lang, nav.key);
        if (label.toLowerCase().includes(q)) {
          matches.push({ label, kind: 'Screen', to: nav.to });
        }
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

  const syncLabel = !user
    ? t(lang, 'guestLocalNote')
    : !isOnline || offlineSyncState === 'waiting_internet'
      ? `${t(lang, 'waitingInternet')}${pendingSyncCount > 0 ? ` (${pendingSyncCount})` : ''}`
      : offlineSyncState === 'sync_failed'
        ? t(lang, 'syncFailedRetry')
        : offlineSyncState === 'device_only'
          ? 'Saved on this device only'
          : offlineSyncState === 'saved_device' && pendingSyncCount > 0
            ? `${t(lang, 'savedDevice')} (${pendingSyncCount})`
            : t(lang, 'cloudSynced');

  return (
    <div className="min-h-screen bg-[var(--pb-bg)] text-[var(--pb-text-primary)]">
      {/* Fixed Header */}
      <header className="no-print fixed inset-x-0 top-0 z-30 flex h-16 items-center justify-between gap-1 sm:gap-2 border-b border-[var(--pb-header-border,var(--pb-border))] bg-[var(--pb-header-bg,var(--pb-surface))] px-2 sm:px-5">
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="hidden h-12 w-12 items-center justify-center rounded-xl border border-[var(--pb-border)] text-[var(--pb-text-secondary)] hover:bg-[var(--pb-surface-muted)] lg:inline-flex"
          >
            {collapsed ? <ChevronRight className="h-5 w-5" /> : <ChevronLeft className="h-5 w-5" />}
          </button>

          <Link to="/app" aria-label={`${brand.displayName} Home`} className="flex items-center gap-2 min-w-0">
            <BrandLogo
              brand={brand}
              sizeClass="h-9 w-9 sm:h-10 sm:w-10"
              textClass="text-base sm:text-lg"
            />
            <div className="hidden min-[440px]:block min-w-0 max-w-[160px] sm:max-w-[220px] leading-tight">
              <div className="truncate text-base font-extrabold tracking-tight">
                {brand.displayName}
              </div>
              <div className="hidden sm:block truncate text-xs font-semibold text-[var(--pb-primary-text)]">
                {brand.tagline || t(lang, 'tagline')}
              </div>
            </div>
          </Link>
        </div>

        {/* Desktop Search */}
        <div className="relative hidden md:block flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--pb-text-secondary)]" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t(lang, 'searchPlaceholder')}
            aria-label="Search app"
            className="h-11 w-full rounded-xl border border-[var(--pb-border)] bg-[var(--pb-surface-muted)] pl-9 pr-3 text-sm placeholder:text-[var(--pb-text-secondary)] focus:bg-[var(--pb-surface)]"
          />
          {searchResults.length > 0 ? (
            <div className="pb-card absolute left-0 right-0 top-12 z-40 divide-y divide-[var(--pb-border)] overflow-hidden shadow-xl">
              {searchResults.map((res, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    navigate(res.to);
                  }}
                  className="flex min-h-[48px] w-full items-center justify-between px-4 py-2.5 text-left text-sm hover:bg-[var(--pb-surface-muted)]"
                >
                  <span className="truncate font-medium">{res.label}</span>
                  <span className="ml-2 shrink-0 rounded-md bg-[var(--pb-primary-light)] px-2 py-0.5 text-xs font-bold text-[var(--pb-primary-text)]">
                    {res.kind}
                  </span>
                </button>
              ))}
            </div>
          ) : null}
        </div>

        {/* Right Controls */}
        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          {/* Easy Mode Quick Pill */}
          <button
            type="button"
            onClick={() => void updateProfile({ easyMode: !data.profile.easyMode })}
            aria-pressed={data.profile.easyMode}
            title={t(lang, 'easyModeLabel')}
            className={`hidden sm:inline-flex min-h-[48px] items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition-colors ${
              data.profile.easyMode
                ? 'border-[var(--pb-primary)] bg-[var(--pb-primary)] text-[var(--pb-on-primary)]'
                : 'border-[var(--pb-border)] bg-[var(--pb-surface)] text-[var(--pb-text-primary)] hover:bg-[var(--pb-surface-muted)]'
            }`}
          >
            <Eye className="h-4 w-4" />
            <span>{t(lang, 'easyModeLabel')}</span>
          </button>

          {canInstall ? (
            <button
              type="button"
              onClick={promptInstall}
              className="hidden md:inline-flex min-h-[48px] items-center gap-1.5 rounded-xl border border-[var(--pb-primary)]/30 bg-[var(--pb-primary-light)] px-3 text-xs font-bold text-[var(--pb-primary-text)]"
            >
              <Download className="h-4 w-4" />
              {t(lang, 'installApp')}
            </button>
          ) : null}

          {/* Compact Mobile Voice Mic Shortcut alongside + Add (44px button, 20px icon) */}
          <button
            type="button"
            onClick={() => setVoiceSheetOpen(true)}
            aria-label={
              lang === 'hi'
                ? 'बोलकर एंट्री करें'
                : lang === 'gu'
                  ? 'બોલીને એન્ટ્રી કરો'
                  : 'Bolkar Entry Karein — start voice entry'
            }
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--pb-mic-accent,#E65100)] text-white shadow-sm hover:opacity-95 active:scale-95 lg:hidden"
          >
            <Mic className="h-5 w-5" aria-hidden="true" />
          </button>

          {/* Visible Quick + Add Action (Mobile & Desktop) */}
          <button
            ref={headerAddBtnRef}
            type="button"
            aria-haspopup="menu"
            aria-expanded={addMenuAnchor === 'header' || addMenuAnchor === 'mobile'}
            onClick={() => {
              setNotifOpen(false);
              setProfileOpen(false);
              if (typeof window !== 'undefined' && window.innerWidth >= 1024) {
                setAddMenuAnchor((prev) => (prev === 'header' ? null : 'header'));
              } else {
                setAddMenuAnchor('mobile');
              }
            }}
            aria-label={
              lang === 'hi'
                ? 'खर्च या आय जोड़ें'
                : lang === 'gu'
                  ? 'ખર્ચ અથવા આવક ઉમેરો'
                  : lang === 'hg'
                    ? 'Add expense ya income'
                    : 'Add expense or income'
            }
            className="inline-flex h-11 sm:h-12 min-w-[44px] sm:min-w-[48px] items-center justify-center gap-1 rounded-xl bg-[var(--pb-primary)] px-2.5 sm:px-3 text-xs font-extrabold text-[var(--pb-on-primary)] shadow-sm hover:bg-[var(--pb-primary-dark)]"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span className="hidden sm:inline">Add</span>
          </button>

          {user ? (
            <button
              type="button"
              onClick={() => void refreshCloudData()}
              aria-label="Refresh cloud data"
              title="Refresh cloud data"
              className="hidden sm:flex h-12 w-12 items-center justify-center rounded-xl border border-[var(--pb-border)] hover:bg-[var(--pb-surface-muted)]"
            >
              <RefreshCw className="h-4 w-4" />
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => {
              const order: LanguageCode[] = ['en', 'hi', 'hg', 'gu'];
              const nextLang = order[(order.indexOf(lang) + 1) % order.length];
              void updateProfile({ preferredLanguage: nextLang });
            }}
            aria-label="Switch language"
            className="flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--pb-border)] bg-[var(--pb-surface)] px-1 text-xs font-bold sm:hidden"
          >
            {lang === 'hi' ? 'हिं' : lang === 'hg' ? 'HG' : lang === 'gu' ? 'ગુ' : 'EN'}
          </button>

          <select
            aria-label="Language"
            value={lang}
            onChange={(e) => void updateProfile({ preferredLanguage: e.target.value as LanguageCode })}
            className="hidden sm:block h-12 rounded-xl border border-[var(--pb-border)] bg-[var(--pb-surface)] px-2.5 text-xs font-bold"
          >
            <option value="en">EN</option>
            <option value="hi">हिंदी</option>
            <option value="hg">Hinglish</option>
            <option value="gu">ગુજરાતી</option>
          </select>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Toggle theme"
            className="hidden sm:flex h-12 w-12 items-center justify-center rounded-xl border border-[var(--pb-border)] hover:bg-[var(--pb-surface-muted)]"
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
              className="relative flex h-11 w-11 sm:h-12 sm:w-12 items-center justify-center rounded-xl border border-[var(--pb-border)] hover:bg-[var(--pb-surface-muted)]"
            >
              <Bell className="h-4 w-4" />
              {notifications.length > 0 ? (
                <span className="absolute right-1.5 top-1.5 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#B45309] px-1 text-[10px] font-bold text-white">
                  {notifications.length}
                </span>
              ) : null}
            </button>

            {notifOpen ? (
              <div className="pb-card fixed left-3 right-3 top-[68px] z-40 p-3.5 shadow-xl sm:absolute sm:left-auto sm:right-0 sm:top-14 sm:w-80">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-sm font-bold">Alerts & Reminders</span>
                  <button
                    type="button"
                    onClick={() => setNotifOpen(false)}
                    aria-label="Close notifications"
                    className="flex h-11 w-11 items-center justify-center rounded-lg"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                {notifications.length === 0 ? (
                  <p className="py-4 text-center text-sm text-[var(--pb-text-secondary)]">
                    All caught up! No overdue bills or budget alerts.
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
                        className="block min-h-[48px] w-full rounded-xl border border-[var(--pb-border)] p-3 text-left hover:bg-[var(--pb-surface-muted)]"
                      >
                        <div className="text-sm font-bold">{n.title}</div>
                        <div className="mt-0.5 text-xs text-[var(--pb-text-secondary)]">{n.detail}</div>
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
              className="flex h-11 min-w-[44px] sm:h-12 sm:min-w-[48px] items-center justify-center gap-2 rounded-xl border border-[var(--pb-border)] px-2 sm:px-2.5 text-sm font-semibold hover:bg-[var(--pb-surface-muted)]"
            >
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[var(--pb-primary)] text-xs font-extrabold text-[var(--pb-on-primary)]">
                {(profileDisplayName || 'P').charAt(0).toUpperCase()}
              </span>
              <span className="hidden md:inline max-w-[110px] truncate">
                {profileShortName}
              </span>
            </button>

            {profileOpen ? (
              <div className="pb-card fixed left-3 right-3 top-[68px] z-40 p-2 shadow-xl sm:absolute sm:left-auto sm:right-0 sm:top-14 sm:w-64">
                <div className="border-b border-[var(--pb-border)] px-3 py-2.5">
                  <div className="truncate text-sm font-bold">{profileDisplayName}</div>
                  <div className="truncate text-xs text-[var(--pb-text-secondary)]">
                    {user?.email || (isGuest ? t(lang, 'guestLocalNote') : '')}
                  </div>
                </div>
                <div className="py-1 text-sm">
                  <Link
                    to="/app/settings"
                    onClick={() => setProfileOpen(false)}
                    className="flex min-h-[48px] items-center gap-2.5 rounded-xl px-3 hover:bg-[var(--pb-surface-muted)]"
                  >
                    <User className="h-4 w-4" />
                    {t(lang, 'settings')}
                  </Link>
                  <Link
                    to="/app/onboarding"
                    onClick={() => setProfileOpen(false)}
                    className="flex min-h-[48px] items-center gap-2.5 rounded-xl px-3 hover:bg-[var(--pb-surface-muted)]"
                  >
                    <Home className="h-4 w-4" />
                    Setup Wizard
                  </Link>
                  <Link
                    to="/app/help"
                    onClick={() => setProfileOpen(false)}
                    className="flex min-h-[48px] items-center gap-2.5 rounded-xl px-3 hover:bg-[var(--pb-surface-muted)]"
                  >
                    <HelpCircle className="h-4 w-4" />
                    {t(lang, 'helpSupport')}
                  </Link>
                  {!user ? (
                    <Link
                      to="/register"
                      onClick={() => setProfileOpen(false)}
                      className="flex min-h-[48px] items-center gap-2.5 rounded-xl px-3 font-bold text-[var(--pb-primary-text)] hover:bg-[var(--pb-primary-light)]"
                    >
                      <ShieldCheck className="h-4 w-4" />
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
                    className="flex min-h-[48px] w-full items-center gap-2.5 rounded-xl px-3 text-left font-semibold text-[#C2413B] hover:bg-red-50 dark:hover:bg-red-950/40"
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
        className={`no-print fixed bottom-0 left-0 top-16 z-20 hidden border-r border-[var(--pb-border)] bg-[var(--pb-surface)] lg:flex lg:flex-col ${
          collapsed ? 'w-20' : 'w-64'
        }`}
      >
        <nav className="flex-1 space-y-2.5 overflow-y-auto p-3 pb-5">
          {SIDEBAR_GROUPS.map((grp) => (
            <div key={grp.titleKey} className="space-y-0.5">
              {!collapsed ? (
                <div className="px-3 text-[11px] font-bold uppercase tracking-wider text-[var(--pb-text-secondary)]">
                  {t(lang, grp.titleKey)}
                </div>
              ) : null}
              {grp.items.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    title={t(lang, item.key)}
                    className={({ isActive }) =>
                      `flex min-h-[48px] items-center gap-3 rounded-xl px-3 py-2 text-sm font-semibold transition-colors ${
                        isActive
                          ? 'bg-[var(--pb-nav-active-bg,var(--pb-primary))] text-[var(--pb-nav-active-text,var(--pb-on-primary))] shadow-sm'
                          : 'text-[var(--pb-text-primary)] hover:bg-[var(--pb-surface-muted)]'
                      }`
                    }
                  >
                    <Icon className="h-5 w-5 shrink-0" />
                    {!collapsed ? <span className="truncate">{t(lang, item.key)}</span> : null}
                  </NavLink>
                );
              })}
            </div>
          ))}
        </nav>

        {!collapsed ? (
          <div className="space-y-1.5 border-t border-[var(--pb-border)] p-3 text-xs text-[var(--pb-text-secondary)]">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 truncate font-medium">
                {isOnline ? <Cloud className="h-3.5 w-3.5 text-[var(--pb-income)]" /> : <CloudOff className="h-3.5 w-3.5 text-[var(--pb-warning)]" />}
                {syncLabel}
              </span>
              {user && pendingSyncCount > 0 && isOnline ? (
                <button
                  type="button"
                  onClick={() => void retryOfflineSync()}
                  className="font-bold text-[var(--pb-primary-text)] hover:underline"
                >
                  Sync
                </button>
              ) : null}
            </div>
            <PoweredByBadge brand={brand} />
          </div>
        ) : null}
      </aside>

      {/* Main Content Area */}
      <main className={`pt-16 pb-[84px] lg:pb-10 ${collapsed ? 'lg:pl-20' : 'lg:pl-64'}`}>
        <div className="mx-auto max-w-5xl px-2.5 py-2.5 sm:px-6 sm:py-5 space-y-3 sm:space-y-4">
          {/* Honest Offline / Sync Banner when offline or pending items exist */}
          {(!isOnline || (user && pendingSyncCount > 0)) ? (
            <div
              role="status"
              className="no-print flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-100"
            >
              <div className="flex items-center gap-2">
                {isOnline ? <RefreshCw className="h-4 w-4 text-[#B45309]" /> : <CloudOff className="h-4 w-4 text-[#B45309]" />}
                <span className="font-semibold">{syncLabel}</span>
                {!isOnline ? (
                  <span className="text-xs opacity-90 hidden sm:inline">
                    — {t(lang, 'networkCheckMsg')}
                  </span>
                ) : null}
              </div>
              {user && isOnline && pendingSyncCount > 0 ? (
                <button
                  type="button"
                  onClick={() => void retryOfflineSync()}
                  className="pb-btn-secondary min-h-[40px] px-3 text-xs"
                >
                  <RotateCw className="h-3.5 w-3.5" />
                  {t(lang, 'retry')}
                </button>
              ) : null}
            </div>
          ) : null}

          {cloudLoadError ? (
            <div className="no-print flex flex-col gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-950 sm:flex-row sm:items-center sm:justify-between dark:border-red-900 dark:bg-red-950/60 dark:text-red-100">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#C2413B]" />
                <div>
                  <div className="font-bold">Cloud sync issue</div>
                  <p className="text-xs opacity-90">{cloudLoadError}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void retryCloudLoad()}
                className="pb-btn-secondary shrink-0 text-xs"
              >
                <RotateCw className="h-3.5 w-3.5" />
                {t(lang, 'retry')}
              </button>
            </div>
          ) : null}

          {/* Safe Guest-to-Account Migration Preview Banner */}
          {guestMigrationPreview && guestMigrationPreview.hasData ? (
            <div className="no-print pb-card border-2 border-[#087F5B] p-4 space-y-3">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="text-sm font-extrabold text-[#087F5B] dark:text-emerald-300">
                    Local Guest Mode Data Found — Import Safely?
                  </div>
                  <p className="mt-0.5 text-xs text-[var(--pb-text-secondary)]">
                    Found {guestMigrationPreview.newExpenses.length} new expenses,{' '}
                    {guestMigrationPreview.newIncomes.length} incomes,{' '}
                    {guestMigrationPreview.newGoals.length} goals, and{' '}
                    {guestMigrationPreview.newShoppingItems.length} grocery items on this device.
                    {guestMigrationPreview.duplicateExpensesCount > 0
                      ? ` (${guestMigrationPreview.duplicateExpensesCount} duplicates skipped automatically.)`
                      : ' Nothing in your cloud account will be overwritten.'}
                  </p>
                </div>
                <div className="flex shrink-0 gap-2">
                  <button
                    type="button"
                    onClick={() => void applyGuestToAccountMigration()}
                    className="pb-btn-primary text-xs px-4"
                  >
                    Import Non-Duplicates
                  </button>
                  <button
                    type="button"
                    onClick={dismissGuestToAccountMigration}
                    className="pb-btn-secondary text-xs px-3"
                  >
                    Skip
                  </button>
                </div>
              </div>
            </div>
          ) : null}

          {v4LocalImportPreview && v4LocalImportPreview.hasData ? (
            <div
              className={`no-print pb-card border-2 p-4 space-y-3 ${
                v4LocalImportPreview.udharConflicts.length > 0
                  ? 'border-amber-500'
                  : 'border-[#087F5B]'
              }`}
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div
                    className={`text-sm font-extrabold ${
                      v4LocalImportPreview.udharConflicts.length > 0
                        ? 'text-amber-700 dark:text-amber-300'
                        : 'text-[#087F5B] dark:text-emerald-300'
                    }`}
                  >
                    {v4LocalImportPreview.udharConflicts.length > 0
                      ? 'Local Udhar Import — Needs review'
                      : 'Existing Local Accounts, Udhar & EMI Found — Import to Cloud?'}
                  </div>
                  <p className="mt-0.5 text-xs text-[var(--pb-text-secondary)]">
                    Found {v4LocalImportPreview.accountsToImport.length} account(s),{' '}
                    {v4LocalImportPreview.udharToImport.length} Udhar entry(s),{' '}
                    {v4LocalImportPreview.recurringToImport.length} recurring rule(s), and{' '}
                    {v4LocalImportPreview.billsToImport.length} bill reminder(s).
                    {v4LocalImportPreview.udharConflicts.length > 0
                      ? ` ${v4LocalImportPreview.udharConflicts.length} Udhar conflict(s) need review — cloud rows were not overwritten and local snapshot + Backup JSON remain kept safe.`
                      : v4LocalImportPreview.skippedDuplicates > 0
                        ? ` (${v4LocalImportPreview.skippedDuplicates} exact duplicates skipped automatically.)`
                        : ' Existing cloud rows will not be overwritten.'}
                  </p>
                </div>
                <div className="flex flex-wrap shrink-0 gap-2">
                  <button
                    type="button"
                    onClick={exportV4LocalBackup}
                    className="pb-btn-secondary text-xs px-3"
                  >
                    <Download className="h-3.5 w-3.5" /> Backup JSON
                  </button>
                  {v4LocalImportPreview.accountsToImport.length +
                    v4LocalImportPreview.udharToImport.length +
                    v4LocalImportPreview.recurringToImport.length +
                    v4LocalImportPreview.billsToImport.length >
                  0 ? (
                    <button
                      type="button"
                      onClick={() => void applyV4LocalImport()}
                      className="pb-btn-primary text-xs px-4"
                    >
                      Import to Account
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={dismissV4LocalImport}
                    className="pb-btn-secondary text-xs px-3"
                  >
                    Later
                  </button>
                </div>
              </div>
              {v4LocalImportPreview.udharConflicts.length > 0 ? (
                <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/70 p-3 dark:border-amber-900/60 dark:bg-amber-950/30">
                  {v4LocalImportPreview.udharConflicts.map((c) => {
                    const localOut = Math.max(0, c.local.principalAmount - c.local.repaidAmount);
                    const cloudOut = Math.max(0, c.cloud.principalAmount - c.cloud.repaidAmount);
                    return (
                      <div
                        key={c.local.id}
                        className="rounded-lg border border-amber-200/80 bg-[var(--pb-surface)] p-2.5 text-xs space-y-1 dark:border-amber-900/50"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-extrabold">
                            {c.local.personName} ({c.local.direction === 'given' ? 'Given' : 'Received'}) • {c.local.entryDate}
                          </span>
                          <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900 dark:bg-amber-900/60 dark:text-amber-200">
                            Needs review
                          </span>
                        </div>
                        <div className="grid gap-1 sm:grid-cols-2 text-[var(--pb-text-secondary)]">
                          <div>
                            <span className="font-bold text-[var(--pb-text-primary)]">Local:</span>{' '}
                            {formatMoney(c.local.principalAmount, currency)} • Repaid{' '}
                            {formatMoney(c.local.repaidAmount, currency)} • Left{' '}
                            {formatMoney(localOut, currency)} • {c.local.status} ({c.local.repayments.length} repayment(s))
                          </div>
                          <div>
                            <span className="font-bold text-[var(--pb-text-primary)]">Cloud:</span>{' '}
                            {formatMoney(c.cloud.principalAmount, currency)} • Repaid{' '}
                            {formatMoney(c.cloud.repaidAmount, currency)} • Left{' '}
                            {formatMoney(cloudOut, currency)} • {c.cloud.status} ({c.cloud.repayments.length} repayment(s))
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </div>
          ) : null}

          {hasPendingV1Migration ? (
            <div className="no-print flex flex-col gap-3 rounded-2xl border border-[var(--pb-primary)]/30 bg-[var(--pb-primary-light)] p-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="text-sm font-bold text-[var(--pb-primary-text)]">
                  Existing PaisaBachao V1 LocalStorage data detected
                </div>
                <p className="text-xs text-[var(--pb-text-secondary)]">
                  Import your saved budget, expenses, grocery items, and quotes safely. Your V1 backup remains preserved.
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

      {/* Mobile 4-Destination Bottom Navigation: Home | Transactions | Reports | More (no oversized floating Mic circle) */}
      <nav
        aria-label="Mobile navigation"
        className="no-print fixed inset-x-0 bottom-0 z-30 grid h-[68px] grid-cols-4 items-center border-t border-[var(--pb-border)] bg-[var(--pb-surface)] px-1 pb-safe-bottom shadow-[0_-4px_20px_rgba(0,0,0,0.06)] lg:hidden"
      >
        <NavLink
          to="/app"
          end
          className={({ isActive }) =>
            `flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[11px] font-bold ${
              isActive ? 'text-[var(--pb-primary-text)]' : 'text-[var(--pb-text-secondary)]'
            }`
          }
        >
          <Home className="h-5 w-5" />
          <span>{t(lang, 'homeTab')}</span>
        </NavLink>

        <div className="relative flex items-center justify-center">
          <NavLink
            to="/app/expenses"
            className={({ isActive }) =>
              `flex min-h-[48px] w-full flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[11px] font-bold ${
                isActive ? 'text-[var(--pb-primary-text)]' : 'text-[var(--pb-text-secondary)]'
              }`
            }
          >
            <ReceiptIndianRupee className="h-5 w-5" />
            <span className="truncate max-w-[74px]">{t(lang, 'expensesTab')}</span>
          </NavLink>
          {pendingReviewCount > 0 ? (
            <Link
              to="/app/expenses?tab=review"
              aria-label={`Review ${pendingReviewCount} pending transaction alerts`}
              className="absolute right-1.5 top-0.5 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[var(--pb-mic-accent,#E65100)] px-1 text-[10px] font-extrabold text-white shadow-sm ring-2 ring-[var(--pb-surface)] hover:scale-105"
            >
              {pendingReviewCount}
            </Link>
          ) : null}
        </div>

        <NavLink
          to="/app/reports"
          className={({ isActive }) =>
            `flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[11px] font-bold ${
              isActive ? 'text-[var(--pb-primary-text)]' : 'text-[var(--pb-text-secondary)]'
            }`
          }
        >
          <BarChart3 className="h-5 w-5" />
          <span>{t(lang, 'reports')}</span>
        </NavLink>

        <button
          type="button"
          onClick={() => setMobileMoreOpen(true)}
          aria-label={t(lang, 'moreTab')}
          className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[11px] font-bold ${
            mobileMoreOpen || isMoreRouteActive
              ? 'text-[var(--pb-primary-text)]'
              : 'text-[var(--pb-text-secondary)]'
          }`}
        >
          <LayoutGrid className="h-5 w-5" />
          <span>{t(lang, 'moreTab')}</span>
        </button>
      </nav>

      {/* Desktop floating Quick Add + Voice Entry controls */}
      <div className="no-print fixed bottom-6 right-6 z-30 hidden lg:flex items-center gap-2.5">
        <button
          ref={fabAddBtnRef}
          type="button"
          aria-haspopup="menu"
          aria-expanded={addMenuAnchor === 'fab'}
          onClick={() => {
            setNotifOpen(false);
            setProfileOpen(false);
            setAddMenuAnchor((prev) => (prev === 'fab' ? null : 'fab'));
          }}
          aria-label="Add Expense or Income"
          className="inline-flex min-h-[52px] items-center gap-2 rounded-full border border-[var(--pb-border)] bg-[var(--pb-surface)] px-4 py-2.5 text-sm font-extrabold text-[var(--pb-text-primary)] shadow-lg hover:bg-[var(--pb-surface-muted)]"
        >
          <Plus className="h-5 w-5 text-[var(--pb-primary-text)]" />
          <span>Add</span>
        </button>
        <button
          type="button"
          onClick={() => setVoiceSheetOpen(true)}
          aria-label="Bolkar Entry Karein"
          className="inline-flex min-h-[56px] items-center gap-2.5 rounded-full bg-[var(--pb-mic-accent,#E65100)] px-5 py-3 text-sm font-extrabold text-white shadow-xl transition-transform hover:scale-[1.02] active:scale-[0.98]"
        >
          <Mic className="h-5 w-5" />
          <span>Bolkar Entry</span>
        </button>
      </div>

      {/* Desktop Anchored Compact + Add Menu (above floating + or below header +) */}
      {isDesktopAddMenuOpen ? (
        <div
          ref={desktopAddMenuRef}
          role="menu"
          aria-label="Quick Add Menu"
          tabIndex={-1}
          style={
            desktopMenuPos
              ? {
                  top: `${desktopMenuPos.top}px`,
                  left: `${desktopMenuPos.left}px`,
                  maxHeight: `${desktopMenuPos.maxHeight}px`,
                }
              : { top: '-9999px', left: '-9999px' }
          }
          className="no-print fixed z-50 w-60 overflow-y-auto rounded-2xl border border-[var(--pb-border)] bg-[var(--pb-surface)] p-1.5 shadow-2xl focus:outline-none focus-visible:ring-2 focus-visible:ring-[#087F5B]"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setAddMenuAnchor(null);
              setQuickSheetMode('expense');
            }}
            className="flex min-h-[44px] w-full items-center gap-2.5 rounded-xl bg-[#087F5B] px-3 py-2 text-left text-sm font-bold text-white hover:bg-[#065F46]"
          >
            <Wallet className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t(lang, 'addExpenseAction')}</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setAddMenuAnchor(null);
              setQuickSheetMode('income');
            }}
            className="mt-1 flex min-h-[44px] w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm font-semibold text-[var(--pb-text-primary)] hover:bg-[var(--pb-surface-muted)]"
          >
            <TrendingUp className="h-4 w-4 shrink-0 text-[#087F5B]" aria-hidden="true" />
            <span>{t(lang, 'addIncomeAction')}</span>
          </button>
          <Link
            to="/app/scanner"
            role="menuitem"
            onClick={() => setAddMenuAnchor(null)}
            className="flex min-h-[44px] w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm font-semibold text-[var(--pb-text-primary)] hover:bg-[var(--pb-surface-muted)]"
          >
            <Camera className="h-4 w-4 shrink-0 text-[var(--pb-primary-text)]" aria-hidden="true" />
            <span>{t(lang, 'scanBillShortcut')}</span>
          </Link>
          <Link
            to="/app/grocery"
            role="menuitem"
            onClick={() => setAddMenuAnchor(null)}
            className="flex min-h-[44px] w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm font-semibold text-[var(--pb-text-primary)] hover:bg-[var(--pb-surface-muted)]"
          >
            <ShoppingBasket className="h-4 w-4 shrink-0 text-[var(--pb-primary-text)]" aria-hidden="true" />
            <span>{t(lang, 'addGroceryItemAction')}</span>
          </Link>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setAddMenuAnchor(null);
              setQuickSheetMode('transfer');
            }}
            className="flex min-h-[44px] w-full items-center gap-2.5 rounded-xl border-t border-[var(--pb-border)] px-3 py-2 pt-2.5 text-left text-sm font-semibold text-[var(--pb-text-primary)] hover:bg-[var(--pb-surface-muted)]"
          >
            <ArrowLeftRight className="h-4 w-4 shrink-0 text-[#2563EB]" aria-hidden="true" />
            <span>{t(lang, 'transferGoalAction')}</span>
          </button>
        </div>
      ) : null}

      {/* Mobile Add Bottom Action Sheet (positioned above the bottom navigation) */}
      {addMenuAnchor === 'mobile' ? (
        <div
          style={addSheetBackdropStyle}
          className="no-print fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 pb-[calc(68px+env(safe-area-inset-bottom))] lg:hidden"
          onClick={() => setAddMenuAnchor(null)}
        >
          <div
            ref={addSheetRef}
            role="dialog"
            aria-modal="true"
            aria-label="Quick Add Menu"
            tabIndex={-1}
            style={
              addSheetMaxHeightPx
                ? { maxHeight: `${Math.max(180, addSheetMaxHeightPx - 76)}px` }
                : undefined
            }
            className="w-full max-w-lg overflow-y-auto rounded-t-3xl border border-[var(--pb-border)] bg-[var(--pb-surface)] p-5 space-y-3 shadow-2xl focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--pb-focus-ring)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-extrabold">
                {lang === 'hi' ? 'क्या जोड़ना चाहते हैं?' : lang === 'hg' ? 'Kya add karna hai?' : 'What would you like to add?'}
              </h2>
              <button
                type="button"
                onClick={() => setAddMenuAnchor(null)}
                aria-label="Close"
                className="flex h-11 w-11 items-center justify-center rounded-xl"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => {
                  setAddMenuAnchor(null);
                  setQuickSheetMode('expense');
                }}
                className="flex min-h-[56px] items-center gap-3 rounded-2xl bg-[var(--pb-primary)] px-4 py-3 text-left font-bold text-[var(--pb-on-primary)]"
              >
                <Wallet className="h-5 w-5 shrink-0" />
                <span>{t(lang, 'addExpenseAction')}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setAddMenuAnchor(null);
                  setQuickSheetMode('income');
                }}
                className="flex min-h-[56px] items-center gap-3 rounded-2xl border border-[var(--pb-border)] px-4 py-3 text-left font-bold hover:bg-[var(--pb-surface-muted)]"
              >
                <TrendingUp className="h-5 w-5 shrink-0 text-[#087F5B]" />
                <span>{t(lang, 'addIncomeAction')}</span>
              </button>
              <Link
                to="/app/scanner"
                onClick={() => setAddMenuAnchor(null)}
                className="flex min-h-[56px] items-center gap-3 rounded-2xl border border-[var(--pb-border)] px-4 py-3 text-left font-bold hover:bg-[var(--pb-surface-muted)]"
              >
                <Camera className="h-5 w-5 shrink-0 text-[var(--pb-primary-text)]" />
                <span>{t(lang, 'scanBillShortcut')}</span>
              </Link>
              <Link
                to="/app/grocery"
                onClick={() => setAddMenuAnchor(null)}
                className="flex min-h-[56px] items-center gap-3 rounded-2xl border border-[var(--pb-border)] px-4 py-3 text-left font-bold hover:bg-[var(--pb-surface-muted)]"
              >
                <ShoppingBasket className="h-5 w-5 shrink-0 text-[var(--pb-primary-text)]" />
                <span>{t(lang, 'addGroceryItemAction')}</span>
              </Link>
              <button
                type="button"
                onClick={() => {
                  setAddMenuAnchor(null);
                  setQuickSheetMode('transfer');
                }}
                className="flex min-h-[56px] items-center gap-3 rounded-2xl border border-[var(--pb-border)] px-4 py-3 text-left font-bold hover:bg-[var(--pb-surface-muted)] sm:col-span-2"
              >
                <ArrowLeftRight className="h-5 w-5 shrink-0 text-[#2563EB]" />
                <span>{t(lang, 'transferGoalAction')}</span>
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Mobile More Grouped Drawer */}
      {mobileMoreOpen ? (
        <div
          className="no-print fixed inset-0 z-50 bg-slate-950/60 lg:hidden"
          onClick={() => setMobileMoreOpen(false)}
        >
          <div
            ref={mobileMoreRef}
            role="dialog"
            aria-modal="true"
            aria-label={t(lang, 'allToolsTitle')}
            tabIndex={-1}
            className="absolute inset-x-0 bottom-0 max-h-[88vh] overflow-y-auto rounded-t-3xl border-t border-[var(--pb-border)] bg-[var(--pb-surface)] p-5 pb-safe-bottom space-y-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-extrabold">{t(lang, 'allToolsTitle')}</h2>
              <button
                type="button"
                onClick={() => setMobileMoreOpen(false)}
                aria-label="Close tools menu"
                className="flex h-12 w-12 items-center justify-center rounded-xl hover:bg-[var(--pb-surface-muted)]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Easy Mode & Quick Switches */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[var(--pb-surface-muted)] p-3">
              <button
                type="button"
                onClick={() => void updateProfile({ easyMode: !data.profile.easyMode })}
                className={`inline-flex min-h-[48px] items-center gap-2 rounded-xl px-4 text-sm font-bold ${
                  data.profile.easyMode
                    ? 'bg-[var(--pb-primary)] text-[var(--pb-on-primary)]'
                    : 'bg-[var(--pb-surface)] border border-[var(--pb-border)]'
                }`}
              >
                <PiggyBank className="h-4 w-4" />
                {t(lang, 'easyModeLabel')}: {data.profile.easyMode ? 'ON' : 'OFF'}
              </button>
              <button
                type="button"
                onClick={toggleTheme}
                className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-[var(--pb-border)] bg-[var(--pb-surface)] px-3.5 text-sm font-semibold"
              >
                {resolvedTheme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                {resolvedTheme === 'dark' ? 'Light' : 'Dark'}
              </button>
            </div>

            {SIDEBAR_GROUPS.map((grp) => (
              <div key={grp.titleKey} className="space-y-2">
                <div className="text-xs font-extrabold uppercase tracking-wider text-[var(--pb-text-secondary)]">
                  {t(lang, grp.titleKey)}
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  {grp.items.map((item) => {
                    const Icon = item.icon;
                    return (
                      <NavLink
                        key={item.to}
                        to={item.to}
                        end={item.end}
                        onClick={() => setMobileMoreOpen(false)}
                        className={({ isActive }) =>
                          `flex min-h-[54px] items-center gap-2.5 rounded-2xl border p-3 text-sm font-semibold ${
                            isActive
                              ? 'border-[var(--pb-primary)] bg-[var(--pb-primary-light)] text-[var(--pb-primary-text)]'
                              : 'border-[var(--pb-border)] bg-[var(--pb-surface)]'
                          }`
                        }
                      >
                        <Icon className="h-5 w-5 shrink-0 text-[var(--pb-primary-text)]" />
                        <span className="leading-snug">{t(lang, item.key)}</span>
                      </NavLink>
                    );
                  })}
                </div>
              </div>
            ))}

            <div className="space-y-3 border-t border-[var(--pb-border)] pt-3 text-xs text-[var(--pb-text-secondary)]">
              <div className="flex flex-wrap items-center gap-2">
                {(['en', 'hi', 'hg', 'gu'] as const).map((code) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => void updateProfile({ preferredLanguage: code })}
                    className={`min-h-[48px] rounded-xl border px-3.5 text-xs font-bold ${
                      lang === code
                        ? 'border-[var(--pb-primary)] bg-[var(--pb-primary)] text-[var(--pb-on-primary)]'
                        : 'border-[var(--pb-border)]'
                    }`}
                  >
                    {code === 'en' ? 'English' : code === 'hi' ? 'हिंदी' : code === 'gu' ? 'ગુજરાતી' : 'Hinglish'}
                  </button>
                ))}
              </div>
              <div className="flex items-center justify-between gap-2">
                <span>{syncLabel}</span>
                {canInstall ? (
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMoreOpen(false);
                      void promptInstall();
                    }}
                    className="pb-btn-secondary min-h-[48px] px-3 text-xs"
                  >
                    <Download className="h-4 w-4" />
                    {t(lang, 'installApp')}
                  </button>
                ) : null}
              </div>
              <PoweredByBadge brand={brand} />
            </div>
          </div>
        </div>
      ) : null}

      <QuickExpenseSheet
        open={quickSheetMode !== null}
        initialMode={quickSheetMode ?? 'expense'}
        onClose={() => setQuickSheetMode(null)}
      />

      <VoiceEntrySheet
        open={voiceSheetOpen}
        autoStartListening
        onClose={() => setVoiceSheetOpen(false)}
      />
    </div>
  );
};
