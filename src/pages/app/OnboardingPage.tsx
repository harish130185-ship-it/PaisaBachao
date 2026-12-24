import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Check, Sparkles } from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { useAuth } from '@/context/AuthContext';
import { useBranding } from '@/context/BrandingContext';
import { useData } from '@/context/DataContext';
import type { LanguageCode } from '@/types/domain';

const GOAL_OPTIONS = [
  { id: 'expenses', en: 'Manage daily expenses', hi: 'दैनिक खर्च लिखना', hg: 'Daily kharche track karna' },
  { id: 'save', en: 'Save money', hi: 'पैसे बचाना', hg: 'Paise bachana' },
  { id: 'grocery', en: 'Compare grocery prices', hi: 'राशन के दाम तुलना करना', hg: 'Grocery ke daam compare karna' },
  { id: 'family', en: 'Manage family budget', hi: 'परिवार का बजट संभालना', hg: 'Family budget manage karna' },
];

export const OnboardingPage: React.FC = () => {
  const { user } = useAuth();
  const { brand } = useBranding();
  const { data, updateProfile, pushToast } = useData();
  const navigate = useNavigate();

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [language, setLanguage] = useState<LanguageCode>(data.profile.preferredLanguage);
  const [selectedGoals, setSelectedGoals] = useState<string[]>(
    data.profile.primaryGoals?.length ? data.profile.primaryGoals : ['expenses', 'save'],
  );
  const [monthlyBudget, setMonthlyBudget] = useState<string>(
    String(data.profile.monthlyBudget || 25000),
  );

  useEffect(() => {
    setLanguage(data.profile.preferredLanguage);
    setMonthlyBudget(String(data.profile.monthlyBudget || 25000));
    if (data.profile.primaryGoals?.length) {
      setSelectedGoals(data.profile.primaryGoals);
    }
  }, [data.profile.preferredLanguage, data.profile.monthlyBudget, data.profile.primaryGoals]);

  const toggleGoal = (id: string) => {
    setSelectedGoals((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const handleFinish = async (skipped = false) => {
    const budgetVal = Math.max(0, Number(monthlyBudget) || 25000);
    const res = await updateProfile({
      preferredLanguage: language,
      primaryGoals: selectedGoals,
      monthlyBudget: budgetVal,
      onboardingCompleted: !skipped,
      onboardingSkipped: skipped,
    });
    if (res.ok) {
      pushToast(
        language === 'hi'
          ? 'स्वागत है! आपका डैशबोर्ड तैयार है।'
          : language === 'hg'
            ? `Swagat hai! Aapka ${brand.appName} taiyaar hai.`
            : `Welcome to ${brand.appName}! You are all set.`,
        'success',
      );
      navigate('/app');
    }
  };

  return (
    <AppShell>
      <div className="mx-auto max-w-xl space-y-5">
        <div className="pb-card p-6 sm:p-8 space-y-6">
          {/* Progress Dots */}
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--pb-primary-light)] px-3 py-1 text-xs font-extrabold text-[var(--pb-primary-text)]">
              <Sparkles className="h-3.5 w-3.5" /> Step {step} of 3
            </span>
            <button
              type="button"
              onClick={() => void handleFinish(true)}
              className="min-h-[44px] px-2 text-sm font-bold text-[var(--pb-text-secondary)] hover:underline"
            >
              Skip
            </button>
          </div>

          {/* STEP 1: Welcome + Language */}
          {step === 1 ? (
            <div className="space-y-5">
              <div>
                <h1 className="pb-heading-screen">Welcome to {brand.appName} 👋</h1>
                <p className="mt-1 text-sm text-[var(--pb-text-secondary)]">
                  {brand.welcomeMessage || `${brand.tagline || 'Har Kharch Mein Bachat'} — Choose your preferred language.`}
                </p>
              </div>

              <div className="grid gap-3">
                {(
                  [
                    ['en', 'English', 'Simple everyday English'],
                    ['hi', 'हिंदी (Hindi)', 'सरल और साफ हिंदी'],
                    ['hg', 'Hinglish', 'Hindi in English script (Aasaan)'],
                    ['gu', 'ગુજરાતી (Gujarati)', 'સરળ ગુજરાતી ભાષા'],
                  ] as const
                ).map(([code, title, desc]) => {
                  const active = language === code;
                  return (
                    <button
                      key={code}
                      type="button"
                      onClick={() => {
                        setLanguage(code);
                        void updateProfile({ preferredLanguage: code });
                      }}
                      className={`flex min-h-[68px] items-center justify-between rounded-2xl border-2 px-5 py-3 text-left transition-colors ${
                        active
                          ? 'border-[#087F5B] bg-[#E8F8F0] text-[#065F46] dark:bg-emerald-950/60 dark:text-emerald-200'
                          : 'border-[var(--pb-border)] bg-[var(--pb-surface)]'
                      }`}
                    >
                      <div>
                        <div className="text-base font-extrabold">{title}</div>
                        <div className="text-xs opacity-80">{desc}</div>
                      </div>
                      {active ? <Check className="h-5 w-5 text-[#087F5B]" /> : null}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => setStep(2)}
                className="pb-btn-primary w-full"
              >
                Continue <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          ) : null}

          {/* STEP 2: What would you like to do? */}
          {step === 2 ? (
            <div className="space-y-5">
              <div>
                <h1 className="pb-heading-screen">
                  {language === 'hi'
                    ? 'आप क्या करना चाहते हैं?'
                    : language === 'hg'
                      ? 'Aap kya karna chahte hain?'
                      : 'What would you like to do?'}
                </h1>
                <p className="mt-1 text-sm text-[var(--pb-text-secondary)]">
                  Select one or more. You can use all features anytime.
                </p>
              </div>

              <div className="grid gap-3">
                {GOAL_OPTIONS.map((opt) => {
                  const active = selectedGoals.includes(opt.id);
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => toggleGoal(opt.id)}
                      className={`flex min-h-[60px] items-center justify-between rounded-2xl border-2 px-4 py-3 text-left font-bold ${
                        active
                          ? 'border-[#087F5B] bg-[#E8F8F0] text-[#065F46] dark:bg-emerald-950/60 dark:text-emerald-200'
                          : 'border-[var(--pb-border)]'
                      }`}
                    >
                      <span>{language === 'gu' ? opt.en : opt[language]}</span>
                      {active ? <Check className="h-5 w-5 text-[#087F5B]" /> : null}
                    </button>
                  );
                })}
              </div>

              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="pb-btn-secondary flex-1"
                >
                  <ArrowLeft className="h-4 w-4" /> Back
                </button>
                <button
                  type="button"
                  onClick={() => setStep(3)}
                  className="pb-btn-primary flex-1"
                >
                  Next <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          ) : null}

          {/* STEP 3: Monthly Budget + Account / Guest Choice */}
          {step === 3 ? (
            <div className="space-y-5">
              <div>
                <h1 className="pb-heading-screen">
                  {language === 'hi'
                    ? 'अपना मासिक बजट तय करें'
                    : language === 'hg'
                      ? 'Apna monthly budget set karein'
                      : 'Set your monthly budget'}
                </h1>
                <p className="mt-1 text-sm text-[var(--pb-text-secondary)]">
                  No bank details or income required. You can change this anytime.
                </p>
              </div>

              <div>
                <label htmlFor="onboarding-monthly-budget" className="mb-1.5 block text-sm font-bold">
                  Monthly Budget (₹)
                </label>
                <div className="flex items-center gap-2 rounded-2xl border-2 border-[var(--pb-border)] px-4 py-2 focus-within:border-[#087F5B]">
                  <span className="text-2xl font-extrabold text-[#087F5B]">₹</span>
                  <input
                    id="onboarding-monthly-budget"
                    type="number"
                    min={0}
                    step={500}
                    value={monthlyBudget}
                    onChange={(e) => setMonthlyBudget(e.target.value)}
                    className="w-full bg-transparent text-2xl font-extrabold tabular-nums focus:outline-none"
                  />
                </div>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {[10000, 15000, 25000, 40000, 60000].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setMonthlyBudget(String(preset))}
                      className="min-h-[44px] rounded-xl border border-[var(--pb-border)] bg-[var(--pb-surface-muted)] px-3 text-xs font-bold"
                    >
                      ₹{preset.toLocaleString('en-IN')}
                    </button>
                  ))}
                </div>
              </div>

              {!user ? (
                <div className="rounded-2xl bg-[var(--pb-surface-muted)] p-3.5 text-xs text-[var(--pb-text-secondary)]">
                  You are currently in <strong>Guest Mode</strong> (saved privately on this device). You can link Google or Email anytime from Settings without losing data.
                </div>
              ) : null}

              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="pb-btn-secondary flex-1"
                >
                  <ArrowLeft className="h-4 w-4" /> Back
                </button>
                <button
                  type="button"
                  onClick={() => void handleFinish(false)}
                  className="pb-btn-primary flex-1"
                >
                  Start Saving <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </AppShell>
  );
};
