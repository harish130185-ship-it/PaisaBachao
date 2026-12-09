import React from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { DataProvider } from '@/context/DataContext';
import { ThemeProvider } from '@/context/ThemeContext';
import { ToastContainer } from '@/components/common/Toast';
import { hasOAuthCallbackParams } from '@/lib/authCallback';

import { LandingPage } from '@/pages/public/LandingPage';
import { AboutPage, ContactPage, PrivacyPage, TermsPage } from '@/pages/public/StaticPages';
import {
  AuthCallbackPage,
  ForgotPasswordPage,
  LoginPage,
  RegisterPage,
  ResetPasswordPage,
} from '@/pages/public/AuthPages';

import { OnboardingPage } from '@/pages/app/OnboardingPage';
import { DashboardPage } from '@/pages/app/DashboardPage';
import { ExpensesPage } from '@/pages/app/ExpensesPage';
import { GroceryPage } from '@/pages/app/GroceryPage';
import { ComparePage } from '@/pages/app/ComparePage';
import { BillScannerPage } from '@/pages/app/BillScannerPage';
import { RechargePage } from '@/pages/app/RechargePage';
import { OffersPage } from '@/pages/app/OffersPage';
import { WishlistPage } from '@/pages/app/WishlistPage';
import { FamilyPage } from '@/pages/app/FamilyPage';
import { SettingsPage } from '@/pages/app/SettingsPage';

const RequireAppAccess: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, isGuest, loading } = useAuth();
  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f4f7f5] text-sm font-medium text-slate-600 dark:bg-slate-950 dark:text-slate-300">
        Loading PaisaBachao...
      </div>
    );
  }
  if (!user && !isGuest) {
    return <Navigate to="/login" replace />;
  }
  return <>{children}</>;
};

const HomeOrOAuthCallback: React.FC = () => {
  const location = useLocation();
  if (hasOAuthCallbackParams(location.search, location.hash)) {
    return <Navigate to={`/auth/callback${location.search}${location.hash}`} replace />;
  }
  return <LandingPage />;
};

export const App: React.FC = () => (
  <ThemeProvider>
    <AuthProvider>
      <DataProvider>
        <BrowserRouter>
          <Routes>
            {/* Public Website */}
            <Route path="/" element={<HomeOrOAuthCallback />} />
            <Route path="/about" element={<AboutPage />} />
            <Route path="/contact" element={<ContactPage />} />
            <Route path="/privacy" element={<PrivacyPage />} />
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

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          <ToastContainer />
        </BrowserRouter>
      </DataProvider>
    </AuthProvider>
  </ThemeProvider>
);

export default App;
