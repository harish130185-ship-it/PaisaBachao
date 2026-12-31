import React, { useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { Download, Menu, Moon, Sun, X } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useBranding } from '@/context/BrandingContext';
import { useData } from '@/context/DataContext';
import { useTheme } from '@/context/ThemeContext';
import { BrandLogo, PoweredByBadge } from '@/components/common/BrandLogo';
import { t } from '@/lib/i18n';
import { usePwaInstall } from '@/lib/pwaInstall';
import type { LanguageCode } from '@/types/domain';

export const PublicLayout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, isGuest } = useAuth();
  const { brand } = useBranding();
  const { data, updateProfile } = useData();
  const { resolvedTheme, toggleTheme } = useTheme();
  const { canInstall, promptInstall } = usePwaInstall();
  const [menuOpen, setMenuOpen] = useState(false);

  const lang = data.profile.preferredLanguage;
  const hasAppAccess = Boolean(user || isGuest);

  return (
    <div className="min-h-screen flex flex-col bg-[var(--pb-bg)] text-[var(--pb-text-primary)]">
      <header className="sticky top-0 z-30 border-b border-[var(--pb-border)] bg-[var(--pb-surface)]">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
          <Link to="/" className="flex items-center gap-2.5 min-w-0">
            <BrandLogo brand={brand} />
            <span className="flex min-w-0 flex-col leading-tight">
              <span className="truncate text-lg font-bold tracking-tight text-slate-900 dark:text-white">
                {brand.displayName}
              </span>
              <span className="truncate text-[11px] font-medium text-[var(--pb-primary-text)]">
                {brand.tagline || t(lang, 'tagline')}
              </span>
            </span>
          </Link>

          <nav className="hidden items-center gap-6 text-sm font-medium md:flex">
            <a href="/#features" className="text-slate-600 hover:text-brand-700 dark:text-slate-300">
              Features
            </a>
            <a href="/#how-it-works" className="text-slate-600 hover:text-brand-700 dark:text-slate-300">
              How it Works
            </a>
            <a href="/#calculator" className="text-slate-600 hover:text-brand-700 dark:text-slate-300">
              Calculator
            </a>
            <NavLink
              to="/about"
              className={({ isActive }) =>
                isActive ? 'text-brand-700 font-semibold dark:text-brand-300' : 'text-slate-600 hover:text-brand-700 dark:text-slate-300'
              }
            >
              About
            </NavLink>
            <NavLink
              to="/contact"
              className={({ isActive }) =>
                isActive ? 'text-brand-700 font-semibold dark:text-brand-300' : 'text-slate-600 hover:text-brand-700 dark:text-slate-300'
              }
            >
              Contact
            </NavLink>
          </nav>

          <div className="hidden items-center gap-2 md:flex">
            {canInstall ? (
              <button
                type="button"
                onClick={promptInstall}
                className="pb-btn-secondary px-3 text-xs"
              >
                <Download className="h-4 w-4" />
                {t(lang, 'installApp')}
              </button>
            ) : null}

            <select
              aria-label="Language"
              value={lang}
              onChange={(e) => updateProfile({ preferredLanguage: e.target.value as LanguageCode })}
              className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <option value="en">English</option>
              <option value="hi">हिंदी</option>
              <option value="hg">Hinglish</option>
            </select>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle color theme"
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              {resolvedTheme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            {hasAppAccess ? (
              <Link to="/app" className="pb-btn-primary">
                Open Dashboard
              </Link>
            ) : (
              <>
                <Link to="/login" className="pb-btn-secondary">
                  {t(lang, 'login')}
                </Link>
                <Link to="/register" className="pb-btn-primary">
                  {t(lang, 'getStarted')}
                </Link>
              </>
            )}
          </div>

          <div className="flex items-center gap-2 md:hidden">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle theme"
              className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-300 dark:border-slate-700"
            >
              {resolvedTheme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-label="Toggle menu"
              className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-300 dark:border-slate-700"
            >
              {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {menuOpen ? (
          <div className="border-t border-slate-200 bg-white px-4 py-4 space-y-3 md:hidden dark:border-slate-800 dark:bg-slate-900">
            <div className="grid grid-cols-2 gap-2 text-sm font-medium">
              <a href="/#features" onClick={() => setMenuOpen(false)} className="rounded-xl p-2.5 hover:bg-slate-100 dark:hover:bg-slate-800">
                Features
              </a>
              <a href="/#calculator" onClick={() => setMenuOpen(false)} className="rounded-xl p-2.5 hover:bg-slate-100 dark:hover:bg-slate-800">
                Calculator
              </a>
              <Link to="/about" onClick={() => setMenuOpen(false)} className="rounded-xl p-2.5 hover:bg-slate-100 dark:hover:bg-slate-800">
                About Us
              </Link>
              <Link to="/contact" onClick={() => setMenuOpen(false)} className="rounded-xl p-2.5 hover:bg-slate-100 dark:hover:bg-slate-800">
                Contact Us
              </Link>
            </div>
            <div className="flex flex-col gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              {canInstall ? (
                <button type="button" onClick={promptInstall} className="pb-btn-secondary w-full">
                  <Download className="h-4 w-4" />
                  {t(lang, 'installApp')}
                </button>
              ) : null}
              {hasAppAccess ? (
                <Link to="/app" onClick={() => setMenuOpen(false)} className="pb-btn-primary w-full">
                  Open Dashboard
                </Link>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <Link to="/login" onClick={() => setMenuOpen(false)} className="pb-btn-secondary">
                    {t(lang, 'login')}
                  </Link>
                  <Link to="/register" onClick={() => setMenuOpen(false)} className="pb-btn-primary">
                    {t(lang, 'getStarted')}
                  </Link>
                </div>
              )}
            </div>
          </div>
        ) : null}
      </header>

      <main className="flex-1">{children}</main>

      <footer className="border-t border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto grid max-w-7xl gap-8 px-4 py-10 sm:px-6 md:grid-cols-4">
          <div className="md:col-span-2 space-y-3">
            <div className="flex items-center gap-2.5">
              <BrandLogo brand={brand} sizeClass="h-9 w-9" textClass="text-lg" showShadow={false} />
              <div className="min-w-0">
                <div className="truncate font-bold text-slate-900 dark:text-white">{brand.displayName}</div>
                <div className="truncate text-xs text-[var(--pb-primary-text)]">
                  {brand.tagline || 'Har Kharch Mein Bachat'}
                </div>
              </div>
            </div>
            <PoweredByBadge brand={brand} />
            <p className="max-w-md text-sm text-slate-600 dark:text-slate-400">
              Honest household expense tracking, family budgeting, local bill OCR, and Smart Basket comparison built for Indian families. No fabricated live prices or misleading savings figures.
            </p>
          </div>
          <div className="space-y-2 text-sm">
            <div className="font-semibold text-slate-900 dark:text-white">Company</div>
            <ul className="space-y-1.5 text-slate-600 dark:text-slate-400">
              <li><Link to="/about" className="hover:text-brand-700">About Us</Link></li>
              <li><Link to="/contact" className="hover:text-brand-700">Contact Us</Link></li>
              <li><Link to="/login" className="hover:text-brand-700">Sign In</Link></li>
              <li><Link to="/register" className="hover:text-brand-700">Create Account</Link></li>
            </ul>
          </div>
          <div className="space-y-2 text-sm">
            <div className="font-semibold text-slate-900 dark:text-white">Legal & Trust</div>
            <ul className="space-y-1.5 text-slate-600 dark:text-slate-400">
              <li><Link to="/privacy" className="hover:text-brand-700">Privacy Policy</Link></li>
              <li><Link to="/delete-account" className="hover:text-brand-700">Delete Account</Link></li>
              <li><Link to="/terms" className="hover:text-brand-700">Terms & Conditions</Link></li>
              <li><a href="/#faq" className="hover:text-brand-700">FAQ</a></li>
            </ul>
          </div>
        </div>
        <div className="border-t border-slate-200 px-4 py-4 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
          © {new Date().getFullYear()} {brand.companyName} • Designed for transparent household savings in India.
        </div>
      </footer>
    </div>
  );
};
