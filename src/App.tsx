import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { BrandingProvider, useBranding } from '@/context/BrandingContext';
import { DataProvider } from '@/context/DataContext';
import { ThemeProvider } from '@/context/ThemeContext';
import { ToastContainer } from '@/components/common/Toast';
import { ErrorBoundary } from '@/components/common/ErrorBoundary';
import { AppLockGate } from '@/components/security/AppLockGate';
import { hasOAuthCallbackParams } from '@/lib/authCallback';

import { LandingPage } from '@/pages/public/LandingPage';
import { AboutPage, ContactPage, PrivacyPage, TermsPage } from '@/pages/public/StaticPages';
import { DeleteAccountPage } from '@/pages/public/DeleteAccountPage';
import {
  AuthCallbackPage,
  ForgotPasswordPage,
  LoginPage,
  RegisterPage,
  ResetPasswordPage,
} from '@/pages/public/AuthPages';

import { DashboardPage } from '@/pages/app/DashboardPage';

// Route-based lazy loading for fast mobile initial load & LCP
const OnboardingPage = lazy(() =>
  import('@/pages/app/OnboardingPage').then((m) => ({ default: m.OnboardingPage })),
);
const ExpensesPage = lazy(() =>
  import('@/pages/app/ExpensesPage').then((m) => ({ default: m.ExpensesPage })),
);
const AccountsUdharPage = lazy(() =>
  import('@/pages/app/AccountsUdharPage').then((m) => ({ default: m.AccountsUdharPage })),
);
const GoalsPage = lazy(() =>
  import('@/pages/app/GoalsPage').then((m) => ({ default: m.GoalsPage })),
);
const BillsPage = lazy(() =>
  import('@/pages/app/BillsPage').then((m) => ({ default: m.BillsPage })),
);
const ReportsPage = lazy(() =>
  import('@/pages/app/ReportsPage').then((m) => ({ default: m.ReportsPage })),
);
const GroceryPage = lazy(() =>
  import('@/pages/app/GroceryPage').then((m) => ({ default: m.GroceryPage })),
);
const ComparePage = lazy(() =>
  import('@/pages/app/ComparePage').then((m) => ({ default: m.ComparePage })),
);
const BillScannerPage = lazy(() =>
  import('@/pages/app/BillScannerPage').then((m) => ({ default: m.BillScannerPage })),
);
const RechargePage = lazy(() =>
  import('@/pages/app/RechargePage').then((m) => ({ default: m.RechargePage })),
);
const OffersPage = lazy(() =>
  import('@/pages/app/OffersPage').then((m) => ({ default: m.OffersPage })),
);
const WishlistPage = lazy(() =>
  import('@/pages/app/WishlistPage').then((m) => ({ default: m.WishlistPage })),
);
const FamilyPage = lazy(() =>
  import('@/pages/app/FamilyPage').then((m) => ({ default: m.FamilyPage })),
);
const SettingsPage = lazy(() =>
  import('@/pages/app/SettingsPage').then((m) => ({ default: m.SettingsPage })),
);
const HelpPage = lazy(() =>
  import('@/pages/app/HelpPage').then((m) => ({ default: m.HelpPage })),
);
// Development-only Branding Preview screen (tree-shaken out of production builds)
const DevBrandingPreviewPage = import.meta.env.DEV
  ? lazy(() =>
      import('@/pages/dev/BrandingPreviewPage').then((m) => ({
        default: m.BrandingPreviewPage,
      })),
    )
  : null;

const PageLoader: React.FC = () => {
  const { brand } = useBranding();
  return (
    <div className="flex min-h-[60vh] items-center justify-center text-sm font-semibold text-[var(--pb-text-secondary)]">
      Loading {brand.displayName}...
    </div>
  );
};

const RequireAppAccess: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, isGuest, loading } = useAuth();
  const { brand } = useBranding();
  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--pb-bg)] text-sm font-semibold text-[var(--pb-text-secondary)]">
        Loading {brand.displayName}...
      </div>
    );
  }
  if (!user && !isGuest) {
    return <Navigate to="/login" replace />;
  }
  return <Suspense fallback={<PageLoader />}>{children}</Suspense>;
};

const HomeOrOAuthCallback: React.FC = () => {
  const location = useLocation();
  if (hasOAuthCallbackParams(location.search, location.hash)) {
    return <Navigate to={`/auth/callback${location.search}${location.hash}`} replace />;
  }
  return <LandingPage />;
};

export const App: React.FC = () => (
  <ErrorBoundary>
    <ThemeProvider>
      <AuthProvider>
        <BrandingProvider>
          <DataProvider>
            <AppLockGate>
          <BrowserRouter>
            <Routes>
              {/* Public Website */}
              <Route path="/" element={<HomeOrOAuthCallback />} />
              <Route path="/about" element={<AboutPage />} />
              <Route path="/contact" element={<ContactPage />} />
              <Route path="/privacy" element={<PrivacyPage />} />
              <Route path="/delete-account" element={<DeleteAccountPage />} />
              <Route path="/terms" element={<TermsPage />} />

              {/* Auth Routes */}
              <Route path="/login" element={<LoginPage />} />
              <Route path="/register" element={<RegisterPage />} />
              <Route path="/forgot-password" element={<ForgotPasswordPage />} />
              <Route path="/reset-password" element={<ResetPasswordPage />} />
              <Route path="/auth/callback" element={<AuthCallbackPage />} />

              {/* Authenticated / Guest App Routes */}
              <Route
                path="/app"
                element={
                  <RequireAppAccess>
                    <DashboardPage />
                  </RequireAppAccess>
                }
              />
              <Route
                path="/app/onboarding"
                element={
                  <RequireAppAccess>
                    <OnboardingPage />
                  </RequireAppAccess>
                }
              />
              <Route
                path="/app/expenses"
                element={
                  <RequireAppAccess>
                    <ExpensesPage />
                  </RequireAppAccess>
                }
              />
              <Route
                path="/app/accounts"
                element={
                  <RequireAppAccess>
                    <AccountsUdharPage />
                  </RequireAppAccess>
                }
              />
              <Route
                path="/app/goals"
                element={
                  <RequireAppAccess>
                    <GoalsPage />
                  </RequireAppAccess>
                }
              />
              <Route
                path="/app/bills"
                element={
                  <RequireAppAccess>
                    <BillsPage />
                  </RequireAppAccess>
                }
              />
              <Route
                path="/app/reports"
                element={
                  <RequireAppAccess>
                    <ReportsPage />
                  </RequireAppAccess>
                }
              />
              <Route
                path="/app/grocery"
                element={
                  <RequireAppAccess>
                    <GroceryPage />
                  </RequireAppAccess>
                }
              />
              <Route
                path="/app/compare"
                element={
                  <RequireAppAccess>
                    <ComparePage />
                  </RequireAppAccess>
                }
              />
              <Route
                path="/app/scanner"
                element={
                  <RequireAppAccess>
                    <BillScannerPage />
                  </RequireAppAccess>
                }
              />
              <Route
                path="/app/recharge"
                element={
                  <RequireAppAccess>
                    <RechargePage />
                  </RequireAppAccess>
                }
              />
              <Route
                path="/app/offers"
                element={
                  <RequireAppAccess>
                    <OffersPage />
                  </RequireAppAccess>
                }
              />
              <Route
                path="/app/wishlist"
                element={
                  <RequireAppAccess>
                    <WishlistPage />
                  </RequireAppAccess>
                }
              />
              <Route
                path="/app/family"
                element={
                  <RequireAppAccess>
                    <FamilyPage />
                  </RequireAppAccess>
                }
              />
              <Route
                path="/app/settings"
                element={
                  <RequireAppAccess>
                    <SettingsPage />
                  </RequireAppAccess>
                }
              />
              <Route
                path="/app/help"
                element={
                  <RequireAppAccess>
                    <HelpPage />
                  </RequireAppAccess>
                }
              />

              {import.meta.env.DEV && DevBrandingPreviewPage ? (
                <Route
                  path="/dev/branding-preview"
                  element={
                    <Suspense fallback={<PageLoader />}>
                      <DevBrandingPreviewPage />
                    </Suspense>
                  }
                />
              ) : null}

              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
            {import.meta.env.VITE_APP_ENV === 'staging' ? (
              <div
                aria-label="Staging environment indicator"
                className="pointer-events-none fixed left-1/2 top-1 z-[9999] -translate-x-1/2 rounded-full border border-amber-700 bg-amber-400 px-3 py-0.5 text-[10px] font-black uppercase tracking-widest text-slate-950 shadow-md"
              >
                STAGING
              </div>
            ) : null}
            <ToastContainer />
          </BrowserRouter>
          </AppLockGate>
        </DataProvider>
        </BrandingProvider>
      </AuthProvider>
    </ThemeProvider>
  </ErrorBoundary>
);

export default App;
