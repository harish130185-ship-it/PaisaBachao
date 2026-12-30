import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Calculator,
  Camera,
  CheckCircle2,
  ChevronDown,
  Download,
  Heart,
  PlayCircle,
  ReceiptIndianRupee,
  Scale,
  ShieldCheck,
  Smartphone,
  Users,
} from 'lucide-react';
import { PublicLayout } from '@/components/layout/PublicLayout';
import { ProcessDemoModal } from '@/components/common/ProcessDemoModal';
import { useAuth } from '@/context/AuthContext';
import { useData } from '@/context/DataContext';
import { formatMoney } from '@/lib/format';
import { usePwaInstall } from '@/lib/pwaInstall';

const FEATURES = [
  {
    icon: Scale,
    title: 'Smart Basket Optimization',
    desc: 'Compare your full grocery list across Amazon, Flipkart, Blinkit, Zepto, BigBasket, JioMart & local kirana shops — factoring delivery fees, platform charges, and minimum order limits.',
  },
  {
    icon: ReceiptIndianRupee,
    title: 'Expense & Category Budgets',
    desc: 'Track daily, weekly, monthly, and yearly expenses with custom category limits, recurring bills, income tracking, CSV exports, and printable reports.',
  },
  {
    icon: Camera,
    title: 'Private Bill Scanner (OCR)',
    desc: 'Scan grocery or pharmacy bills directly in your browser using local Tesseract OCR. Review low-confidence lines before saving — no forced cloud uploads.',
  },
  {
    icon: Users,
    title: 'Family Budget & Shared Lists',
    desc: 'Invite household members with Owner and Member roles, share monthly budgets and ration lists, while keeping personal expenses strictly private.',
  },
  {
    icon: Smartphone,
    title: 'Mobile Recharge Comparison',
    desc: 'Compare ₹/day value across Jio, Airtel, Vi, and BSNL plans with direct links to official operator recharge pages.',
  },
  {
    icon: Heart,
    title: 'Wishlist & Honest Price Tracking',
    desc: 'Track verified price history against your target budget without misleading fake live feeds or simulated background alerts.',
  },
];

const FAQS = [
  {
    q: 'Are grocery prices or recharge plans fabricated or scraped without permission?',
    a: 'Never. Where official partner APIs (such as Amazon Creators API) are not configured, PaisaBachao uses clearly labeled manual/user-verified entries and official operator links. Every quote shows its source and last updated timestamp.',
  },
  {
    q: 'Can I use PaisaBachao without creating an account?',
    a: 'Yes. Guest Mode runs immediately in your browser using local storage and includes one-click safe migration if you used PaisaBachao V1 earlier. Sign in with Google or Email anytime to sync across devices and share with family.',
  },
  {
    q: 'How does Smart Basket save more than picking the cheapest item everywhere?',
    a: 'Splitting an order across 4 stores can trigger 4 separate delivery and platform fees or violate minimum order thresholds. Smart Basket evaluates complete combinations including fees and minimum orders to find the genuinely lowest final payable bill.',
  },
  {
    q: 'What happens to bill photos I scan with Bill Scanner?',
    a: 'OCR text extraction runs locally on your device via Tesseract.js. Bill images stay in your session unless you explicitly choose to save them to your private account storage.',
  },
];

export const LandingPage: React.FC = () => {
  const { user, isGuest, enterGuestMode } = useAuth();
  const { data } = useData();
  const { canInstall, promptInstall } = usePwaInstall();
  const navigate = useNavigate();

  const [monthlySpend, setMonthlySpend] = useState(12000);
  const [savingsPct, setSavingsPct] = useState(8);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [demoOpen, setDemoOpen] = useState(false);

  const monthlyEst = (Math.max(0, monthlySpend) * Math.min(100, Math.max(0, savingsPct))) / 100;
  const yearlyEst = monthlyEst * 12;

  const handleGuestStart = () => {
    enterGuestMode();
    navigate('/app');
  };

  return (
    <PublicLayout>
      {/* Hero */}
      <section className="relative overflow-hidden bg-gradient-to-b from-[#E8F8F0] via-[var(--pb-surface)] to-[var(--pb-bg)] py-14 sm:py-20 dark:from-emerald-950/30 dark:via-slate-950 dark:to-slate-950">
        <div className="mx-auto grid max-w-7xl items-center gap-10 px-4 sm:px-6 lg:grid-cols-2">
          <div className="space-y-6">
            <div className="inline-flex items-center gap-2 rounded-full border border-brand-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-brand-800 shadow-sm dark:border-brand-800 dark:bg-slate-900 dark:text-brand-300">
              <ShieldCheck className="h-4 w-4 text-brand-600" />
              Built for Indian Households • Transparent & Private
            </div>
            <h1 className="text-4xl font-extrabold tracking-tight text-slate-900 sm:text-5xl dark:text-white">
              Smart everyday savings.{' '}
              <span className="text-brand-600 dark:text-brand-400">Har Kharch Mein Bachat.</span>
            </h1>
            <p className="max-w-xl text-lg text-slate-600 dark:text-slate-300">
              Manage family budgets, compare grocery baskets with delivery & platform fees included, scan bills privately, and track genuine savings in INR — without fake prices or clutter.
            </p>
            <div className="flex flex-wrap gap-3">
              {user || isGuest ? (
                <Link to="/app" className="pb-btn-primary px-6 py-3 text-base">
                  Open Dashboard <ArrowRight className="h-4 w-4" />
                </Link>
              ) : (
                <>
                  <Link to="/register" className="pb-btn-primary px-6 py-3 text-base">
                    Get Started Free <ArrowRight className="h-4 w-4" />
                  </Link>
                  <button
                    type="button"
                    onClick={handleGuestStart}
                    className="pb-btn-secondary px-5 py-3 text-base"
                  >
                    Try Guest Mode
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setDemoOpen(true)}
                className="pb-btn-secondary px-5 py-3 text-base"
              >
                <PlayCircle className="h-4 w-4 text-brand-600 dark:text-brand-400" />
                Demo of Process
              </button>
              {canInstall ? (
                <button
                  type="button"
                  onClick={promptInstall}
                  className="pb-btn-secondary px-5 py-3 text-base"
                >
                  <Download className="h-4 w-4" />
                  Install App
                </button>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center gap-4 pt-2 text-xs font-medium text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-brand-600" /> English, हिंदी & Hinglish
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-brand-600" /> Works Offline (PWA)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-brand-600" /> Safe V1 Data Migration
              </span>
            </div>
          </div>

          {/* Preview Card */}
          <div className="pb-card p-6 sm:p-8 space-y-5 border-brand-200/70 dark:border-slate-800">
            <div className="flex items-center justify-between border-b border-slate-100 pb-4 dark:border-slate-800">
              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-brand-700 dark:text-brand-300">
                  Smart Basket Example
                </div>
                <div className="text-lg font-bold">Total Final Payable Comparison</div>
              </div>
              <span className="rounded-lg bg-brand-100 px-2.5 py-1 text-xs font-semibold text-brand-800 dark:bg-brand-900/50 dark:text-brand-200">
                Includes Delivery Fees
              </span>
            </div>

            <div className="space-y-3 text-sm">
              <div className="flex items-center justify-between rounded-xl border border-slate-200 p-3.5 dark:border-slate-800">
                <div>
                  <div className="font-semibold">Naive item-by-item split</div>
                  <div className="text-xs text-slate-500">Cheapest items across 3 apps + 3 delivery fees</div>
                </div>
                <div className="font-semibold text-slate-600 dark:text-slate-300">₹1,320.00</div>
              </div>
              <div className="flex items-center justify-between rounded-xl border border-slate-200 p-3.5 dark:border-slate-800">
                <div>
                  <div className="font-semibold">Single-store basket</div>
                  <div className="text-xs text-slate-500">All items from one store (1 delivery fee)</div>
                </div>
                <div className="font-semibold text-slate-700 dark:text-slate-200">₹1,245.00</div>
              </div>
              <div className="flex items-center justify-between rounded-xl border-2 border-brand-500 bg-brand-50/70 p-3.5 dark:bg-brand-950/40">
                <div>
                  <div className="font-bold text-brand-900 dark:text-brand-100">Smart Basket Optimal</div>
                  <div className="text-xs text-brand-800 dark:text-brand-300">
                    Optimized 2-store split clearing minimum orders
                  </div>
                </div>
                <div className="text-lg font-extrabold text-brand-700 dark:text-brand-300">₹1,165.00</div>
              </div>
            </div>

            <p className="text-xs text-slate-500 dark:text-slate-400">
              Illustrative workflow example showing how Smart Basket accounts for store delivery charges and minimum orders. Actual savings depend on your entered quotes.
            </p>
          </div>
        </div>
      </section>

      {/* Features */}
      <section id="features" className="mx-auto max-w-7xl px-4 py-16 sm:px-6">
        <div className="max-w-2xl space-y-2">
          <h2 className="text-3xl font-bold tracking-tight">Everything your household needs to save</h2>
          <p className="text-slate-600 dark:text-slate-400">
            Designed with clear typography, accessible buttons, and practical Indian rupee workflows for every generation.
          </p>
        </div>

        <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((f) => {
            const Icon = f.icon;
            return (
              <div key={f.title} className="pb-card p-6 transition hover:border-brand-300 dark:hover:border-brand-700">
                <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl bg-brand-100 text-brand-700 dark:bg-brand-900/50 dark:text-brand-300">
                  <Icon className="h-5 w-5" />
                </div>
                <h3 className="text-lg font-bold">{f.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">{f.desc}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* How it works */}
      <section id="how-it-works" className="border-y border-slate-200 bg-white py-16 dark:border-slate-800 dark:bg-slate-900/60">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <h2 className="text-3xl font-bold tracking-tight">How PaisaBachao works</h2>
          <div className="mt-8 grid gap-6 md:grid-cols-4">
            {[
              { step: '01', title: 'Set your household budget', desc: 'Pick monthly budget, category limits, preferred stores, and INR default.' },
              { step: '02', title: 'Build your ration list', desc: 'Add Indian grocery products in kg, g, L, ml, packs, or pieces.' },
              { step: '03', title: 'Compare true final totals', desc: 'Include delivery, platform fees, and minimum order rules across stores.' },
              { step: '04', title: 'Track real savings', desc: 'Scan bills locally, log recurring expenses, and monitor family spending.' },
            ].map((item) => (
              <div key={item.step} className="rounded-2xl border border-slate-200 bg-[#f4f7f5] p-5 dark:border-slate-800 dark:bg-slate-950">
                <div className="text-xs font-extrabold tracking-widest text-brand-600 dark:text-brand-400">
                  STEP {item.step}
                </div>
                <h3 className="mt-2 text-base font-bold">{item.title}</h3>
                <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">{item.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Interactive Savings Calculator */}
      <section id="calculator" className="mx-auto max-w-5xl px-4 py-16 sm:px-6">
        <div className="pb-card p-6 sm:p-10">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-600 text-white">
              <Calculator className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-2xl font-bold">Savings Opportunity Calculator</h2>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Estimate how much disciplined basket comparison and budget tracking can save each year.
              </p>
            </div>
          </div>

          <div className="mt-8 grid gap-6 md:grid-cols-2">
            <div className="space-y-4">
              <div>
                <label htmlFor="calc-monthly-spend" className="mb-1.5 block text-sm font-semibold">
                  Monthly household shopping &amp; grocery spend (₹)
                </label>
                <input
                  id="calc-monthly-spend"
                  type="number"
                  min={0}
                  step={500}
                  value={monthlySpend}
                  onChange={(e) => setMonthlySpend(Math.max(0, Number(e.target.value) || 0))}
                  className="pb-input"
                />
              </div>
              <div>
                <label htmlFor="calc-savings-pct" className="mb-1.5 block text-sm font-semibold">
                  Assumed comparison &amp; planning savings ({savingsPct}%)
                </label>
                <input
                  id="calc-savings-pct"
                  type="range"
                  min={1}
                  max={25}
                  value={savingsPct}
                  onChange={(e) => setSavingsPct(Number(e.target.value))}
                  className="w-full accent-brand-600"
                />
              </div>
            </div>

            <div className="flex flex-col justify-center rounded-2xl bg-[#065F46] p-6 text-white">
              <div className="text-xs font-semibold uppercase tracking-wider text-emerald-50">
                Estimated Potential Savings (Not Guaranteed)
              </div>
              <div className="mt-2 text-3xl font-extrabold text-white">
                {formatMoney(monthlyEst, data.profile.currency)} / month
              </div>
              <div className="mt-1 text-lg font-semibold text-emerald-50">
                {formatMoney(yearlyEst, data.profile.currency)} / year
              </div>
              <p className="mt-3 text-xs text-emerald-50">
                Actual recorded savings inside your dashboard are always calculated strictly from your recorded income, budgets, and expenses.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="mx-auto max-w-4xl px-4 pb-20 sm:px-6">
        <h2 className="text-3xl font-bold tracking-tight text-center">Frequently Asked Questions</h2>
        <div className="mt-8 space-y-3">
          {FAQS.map((item, idx) => {
            const isOpen = openFaq === idx;
            return (
              <div key={item.q} className="pb-card overflow-hidden">
                <button
                  type="button"
                  onClick={() => setOpenFaq(isOpen ? null : idx)}
                  className="flex w-full items-center justify-between px-5 py-4 text-left font-semibold"
                >
                  <span>{item.q}</span>
                  <ChevronDown className={`h-5 w-5 shrink-0 transition ${isOpen ? 'rotate-180' : ''}`} />
                </button>
                {isOpen ? (
                  <div className="border-t border-slate-100 px-5 py-4 text-sm text-slate-600 dark:border-slate-800 dark:text-slate-400">
                    {item.a}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </section>
      <ProcessDemoModal open={demoOpen} onClose={() => setDemoOpen(false)} />
    </PublicLayout>
  );
};
