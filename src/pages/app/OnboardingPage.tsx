import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, Sparkles } from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { useData } from '@/context/DataContext';
import { DEFAULT_STORES, type LanguageCode } from '@/types/domain';

export const OnboardingPage: React.FC = () => {
  const { data, updateProfile, addGoal, pushToast } = useData();
  const navigate = useNavigate();

  const [monthlyBudget, setMonthlyBudget] = useState<string>(String(data.profile.monthlyBudget || 25000));
  const [monthlyIncome, setMonthlyIncome] = useState<string>(
    data.profile.monthlyIncome !== null ? String(data.profile.monthlyIncome) : '',
  );
  const [approxGrocery, setApproxGrocery] = useState<string>(
    data.profile.approxGroceryExpense !== null ? String(data.profile.approxGroceryExpense) : '',
  );
  const [familySize, setFamilySize] = useState<string>(String(data.profile.familySize || 1));
  const [language, setLanguage] = useState<LanguageCode>(data.profile.preferredLanguage);
  const [platforms, setPlatforms] = useState<string[]>(data.profile.preferredPlatforms);
  const [goalTitle, setGoalTitle] = useState('');
  const [goalTarget, setGoalTarget] = useState('');

  const togglePlatform = (store: string) => {
    setPlatforms((prev) =>
      prev.includes(store) ? prev.filter((s) => s !== store) : [...prev, store],
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await updateProfile({
      monthlyBudget: Math.max(0, Number(monthlyBudget) || 25000),
      monthlyIncome: monthlyIncome.trim() ? Math.max(0, Number(monthlyIncome) || 0) : null,
      approxGroceryExpense: approxGrocery.trim() ? Math.max(0, Number(approxGrocery) || 0) : null,
      familySize: Math.max(1, Math.min(50, Number(familySize) || 1)),
      preferredPlatforms: platforms.length ? platforms : ['Local shop'],
      preferredLanguage: language,
      onboardingCompleted: true,
      onboardingSkipped: false,
    });

    if (!res.ok) return;

    if (goalTitle.trim() && Number(goalTarget) > 0) {
      await addGoal({
        title: goalTitle.trim(),
        targetAmount: Number(goalTarget),
        savedAmount: 0,
        targetDate: null,
        status: 'active',
      });
    }

    pushToast('Preferences saved! Welcome to PaisaBachao.', 'success');
    navigate('/app');
  };

  const handleSkip = async () => {
    await updateProfile({ onboardingSkipped: true });
    navigate('/app');
  };

  return (
    <AppShell>
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="pb-card p-6 sm:p-8">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="inline-flex items-center gap-1.5 rounded-full bg-brand-100 px-3 py-1 text-xs font-semibold text-brand-800 dark:bg-brand-900/50 dark:text-brand-200">
                <Sparkles className="h-3.5 w-3.5" /> Optional Setup (1 minute)
              </div>
              <h1 className="mt-3 text-2xl font-bold">Personalize your household dashboard</h1>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                Share a few optional details so PaisaBachao can tailor budget alerts and grocery savings suggestions. You can skip or edit these anytime.
              </p>
            </div>
            <button type="button" onClick={handleSkip} className="pb-btn-secondary shrink-0 text-xs">
              Skip for now
            </button>
          </div>

          <form onSubmit={handleSave} className="mt-6 space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-sm font-semibold">Monthly Household Budget (₹)</label>
                <input
                  type="number"
                  min={0}
                  step={100}
                  required
                  value={monthlyBudget}
                  onChange={(e) => setMonthlyBudget(e.target.value)}
                  className="pb-input"
                />
              </div>
              <div>
                <label className="mb-1 block text-sm font-semibold">Monthly Income (₹, optional)</label>
                <input
                  type="number"
                  min={0}
                  step={500}
                  value={monthlyIncome}
                  onChange={(e) => setMonthlyIncome(e.target.value)}
                  className="pb-input"
                  placeholder="Optional for actual savings tracking"
                />
              </div>
              <div>
                <label className="mb-1 block text-sm font-semibold">Approx. Monthly Grocery Spend (₹)</label>
                <input
                  type="number"
                  min={0}
                  step={100}
                  value={approxGrocery}
                  onChange={(e) => setApproxGrocery(e.target.value)}
                  className="pb-input"
                  placeholder="e.g. 8000"
                />
              </div>
              <div>
                <label className="mb-1 block text-sm font-semibold">Family Size (members)</label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={familySize}
                  onChange={(e) => setFamilySize(e.target.value)}
                  className="pb-input"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-semibold">Preferred Language</label>
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    ['en', 'English'],
                    ['hi', 'हिंदी'],
                    ['hg', 'Hinglish'],
                  ] as const
                ).map(([code, label]) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => setLanguage(code)}
                    className={`min-h-[44px] rounded-xl border px-4 py-2 text-sm font-semibold ${
                      language === code
                        ? 'border-brand-600 bg-brand-600 text-white'
                        : 'border-slate-300 dark:border-slate-700'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-semibold">Preferred Shopping Platforms</label>
              <div className="flex flex-wrap gap-2">
                {DEFAULT_STORES.map((store) => {
                  const active = platforms.includes(store);
                  return (
                    <button
                      key={store}
                      type="button"
                      onClick={() => togglePlatform(store)}
                      className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-sm font-medium ${
                        active
                          ? 'border-brand-600 bg-brand-50 text-brand-800 dark:bg-brand-950 dark:text-brand-200'
                          : 'border-slate-300 text-slate-600 dark:border-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {active ? <Check className="h-3.5 w-3.5" /> : null}
                      {store}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 p-4 dark:border-slate-800">
              <div className="text-sm font-semibold">First Savings Goal (optional)</div>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <input
                  type="text"
                  value={goalTitle}
                  onChange={(e) => setGoalTitle(e.target.value)}
                  className="pb-input"
                  placeholder="e.g. Emergency Fund or Festival Savings"
                />
                <input
                  type="number"
                  min={0}
                  step={100}
                  value={goalTarget}
                  onChange={(e) => setGoalTarget(e.target.value)}
                  className="pb-input"
                  placeholder="Target amount ₹"
                />
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-3 pt-2">
              <button type="button" onClick={handleSkip} className="pb-btn-secondary">
                Skip
              </button>
              <button type="submit" className="pb-btn-primary">
                Save & Continue to Dashboard
              </button>
            </div>
          </form>
        </div>
      </div>
    </AppShell>
  );
};
