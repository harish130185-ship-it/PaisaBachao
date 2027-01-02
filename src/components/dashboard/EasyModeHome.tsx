import React from 'react';
import { Link } from 'react-router-dom';
import {
  Camera,
  Eye,
  EyeOff,
  Mic,
  PlusCircle,
  ReceiptIndianRupee,
  Scale,
  Volume2,
  Wallet,
} from 'lucide-react';
import { formatMoneyClean } from '@/lib/format';
import { getTimeGreeting, t } from '@/lib/i18n';
import type { PeriodFinancialSummary } from '@/lib/finance';
import type { CurrencyCode, LanguageCode } from '@/types/domain';

interface EasyModeHomeProps {
  name: string;
  lang: LanguageCode;
  currency: CurrencyCode;
  timezone: string;
  hideAmounts: boolean;
  summary: PeriodFinancialSummary;
  showSuggestedDailySpend?: boolean;
  onToggleHide: () => void;
  onExitEasyMode: () => void;
  onOpenAddExpense: () => void;
  onOpenVoiceEntry?: () => void;
}

export const EasyModeHome: React.FC<EasyModeHomeProps> = ({
  name,
  lang,
  currency,
  timezone,
  hideAmounts,
  summary,
  showSuggestedDailySpend = false,
  onToggleHide,
  onExitEasyMode,
  onOpenAddExpense,
  onOpenVoiceEntry,
}) => {
  const greeting = getTimeGreeting(lang, name, timezone);
  const masked = '₹ •••••';
  const speechAvailable = typeof window !== 'undefined' && 'speechSynthesis' in window;

  const speakSummary = () => {
    if (!speechAvailable) return;
    window.speechSynthesis.cancel();
    const text =
      lang === 'hi'
        ? `नमस्ते। इस महीने आपका ${Math.round(summary.netExpenses)} रुपये खर्च हुआ है और बजट में ${Math.round(Math.max(0, summary.remainingBudget))} रुपये बाकी हैं।`
        : lang === 'gu'
          ? `નમસ્તે. આ મહિને તમારો ${Math.round(summary.netExpenses)} રૂપિયા ખર્ચ થયો છે અને બજેટમાં ${Math.round(Math.max(0, summary.remainingBudget))} રૂપિયા બાકી છે.`
          : lang === 'hg'
            ? `Namaste. Is mahine aapka ${Math.round(summary.netExpenses)} rupaye kharch hua hai aur budget mein ${Math.round(Math.max(0, summary.remainingBudget))} rupaye baaki hain.`
            : `Hello. You have spent ${Math.round(summary.netExpenses)} rupees this month and have ${Math.round(Math.max(0, summary.remainingBudget))} rupees remaining in your budget.`;
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = lang === 'hi' ? 'hi-IN' : lang === 'gu' ? 'gu-IN' : 'en-IN';
    window.speechSynthesis.speak(utter);
  };

  return (
    <div className="space-y-5">
      {/* Clear Easy Mode Header */}
      <div className="pb-card p-5 space-y-3 border-2 border-[#087F5B]/30">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="inline-block rounded-lg bg-[#E8F8F0] px-3 py-1 text-xs font-extrabold text-[#065F46] dark:bg-emerald-950 dark:text-emerald-200">
              {t(lang, 'easyModeLabel')} ON
            </span>
            <h1 className="mt-2 pb-heading-screen">{greeting.title}</h1>
            <p className="text-base text-[var(--pb-text-secondary)]">{greeting.subtitle}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {speechAvailable ? (
              <button
                type="button"
                onClick={speakSummary}
                className="pb-btn-secondary px-4"
              >
                <Volume2 className="h-5 w-5 text-[#087F5B]" />
                <span>{lang === 'hi' ? 'सुनें' : lang === 'gu' ? 'સાંભળો' : lang === 'hg' ? 'Sunein' : 'Listen'}</span>
              </button>
            ) : null}
            <button
              type="button"
              onClick={onExitEasyMode}
              className="pb-btn-secondary px-4"
            >
              {lang === 'hi' ? 'सामान्य मोड' : lang === 'gu' ? 'સામાન્ય મોડ' : lang === 'hg' ? 'Normal Mode' : 'Standard View'}
            </button>
          </div>
        </div>
      </div>

      {/* 2. Check Remaining Budget (Big Simple Card) */}
      <section aria-label="Remaining Budget" className="pb-card p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-2 text-lg font-bold">
            <Wallet className="h-6 w-6 text-[#087F5B]" />
            {summary.remainingBudget < 0 ? t(lang, 'overBudgetLabel') : t(lang, 'remainingBudget')}
          </span>
          <button
            type="button"
            onClick={onToggleHide}
            aria-label={hideAmounts ? t(lang, 'showAmounts') : t(lang, 'hideAmounts')}
            className="pb-btn-secondary min-h-[48px] px-3"
          >
            {hideAmounts ? <Eye className="h-5 w-5" /> : <EyeOff className="h-5 w-5" />}
          </button>
        </div>

        <div
          className={`text-4xl font-extrabold tabular-nums ${
            summary.remainingBudget < 0 ? 'text-[#C2413B]' : 'text-[#087F5B] dark:text-emerald-300'
          }`}
        >
          {hideAmounts ? masked : formatMoneyClean(Math.abs(summary.remainingBudget), currency)}
        </div>

        <p className="text-base text-[var(--pb-text-secondary)]">
          {hideAmounts
            ? lang === 'hi'
              ? 'गोपनीयता के लिए राशि छिपी है'
              : lang === 'gu'
                ? 'ગોપનીયતા માટે રકમ છુપાવેલી છે'
                : 'Amounts hidden for privacy'
            : `${summary.netExpenses < 0 ? `−${formatMoneyClean(Math.abs(summary.netExpenses), currency)}` : formatMoneyClean(summary.netExpenses, currency)} ${t(lang, 'totalExpenses')} / ${formatMoneyClean(summary.budgetAmount, currency)} ${t(lang, 'monthlyBudget')}`}
        </p>

        {showSuggestedDailySpend &&
        summary.suggestedDailyLimit !== null &&
        summary.monthState === 'current' ? (
          <div className="rounded-2xl bg-[#E8F8F0] p-4 text-base font-bold text-[#065F46] dark:bg-emerald-950/60 dark:text-emerald-200">
            {t(lang, 'dailyBudgetLimit')}:{' '}
            {hideAmounts ? masked : formatMoneyClean(summary.suggestedDailyLimit, currency)}
          </div>
        ) : null}
      </section>

      {/* 5 Huge Easy-to-Tap Actions with Step-by-step Guidance */}
      <section aria-label="Easy Actions" className="space-y-3">
        {onOpenVoiceEntry ? (
          <button
            type="button"
            onClick={onOpenVoiceEntry}
            className="flex min-h-[82px] w-full items-center gap-4 rounded-2xl bg-[var(--pb-mic-accent,#E65100)] px-6 py-4 text-left text-white shadow-md hover:opacity-95"
          >
            <Mic className="h-9 w-9 shrink-0" />
            <div>
              <div className="text-xl font-extrabold">
                {lang === 'hi'
                  ? 'बोलकर एंट्री करें'
                  : lang === 'gu'
                    ? 'બોલીને એન્ટ્રી કરો'
                    : 'Bolkar Entry Karein'}
              </div>
              <div className="text-sm text-orange-100">
                {lang === 'hi'
                  ? 'बस बोलिए, हिसाब हो जाएगा'
                  : lang === 'gu'
                    ? 'બસ બોલો, હિસાબ થઈ જશે'
                    : 'Bas boliye, hisaab ho jayega'}
              </div>
            </div>
          </button>
        ) : null}

        <button
          type="button"
          onClick={onOpenAddExpense}
          className="flex min-h-[76px] w-full items-center gap-4 rounded-2xl bg-[#087F5B] px-6 py-4 text-left text-white shadow-md hover:bg-[#065F46]"
        >
          <PlusCircle className="h-8 w-8 shrink-0" />
          <div>
            <div className="text-xl font-extrabold">1. {t(lang, 'addExpenseAction')}</div>
            <div className="text-sm text-emerald-100">
              {lang === 'hi'
                ? 'राशि डालें और सेव दबाएं'
                : lang === 'gu'
                  ? 'રકમ લખો અને સેવ દબાવો'
                  : lang === 'hg'
                    ? 'Amount daalein aur Save dabayein'
                    : 'Tap to type amount & save in 5 seconds'}
            </div>
          </div>
        </button>

        <Link
          to="/app/expenses"
          className="pb-card flex min-h-[72px] w-full items-center gap-4 px-6 py-4 hover:bg-[var(--pb-surface-muted)]"
        >
          <ReceiptIndianRupee className="h-7 w-7 shrink-0 text-[#087F5B]" />
          <div>
            <div className="text-lg font-extrabold">2. {t(lang, 'expenses')}</div>
            <div className="text-sm text-[var(--pb-text-secondary)]">
              {lang === 'hi'
                ? 'अपने पुराने खर्च और बजट देखें'
                : lang === 'gu'
                  ? 'તમારા જૂના ખર્ચ અને બજેટ જુઓ'
                  : lang === 'hg'
                    ? 'Apne saare kharche aur budget dekhein'
                    : 'See your expense history and budget'}
            </div>
          </div>
        </Link>

        <Link
          to="/app/compare"
          className="pb-card flex min-h-[72px] w-full items-center gap-4 px-6 py-4 hover:bg-[var(--pb-surface-muted)]"
        >
          <Scale className="h-7 w-7 shrink-0 text-[#087F5B]" />
          <div>
            <div className="text-lg font-extrabold">3. {t(lang, 'compareGroceryAction')}</div>
            <div className="text-sm text-[var(--pb-text-secondary)]">
              {lang === 'hi'
                ? 'किस दुकान पर राशन सबसे सस्ता है देखें'
                : lang === 'gu'
                  ? 'કઈ દુકાને કરિયાણું સૌથી સસ્તું છે તે જુઓ'
                  : lang === 'hg'
                    ? 'Sabse sasta store bill check karein'
                    : 'Find the cheapest store for your grocery list'}
            </div>
          </div>
        </Link>

        <Link
          to="/app/scanner"
          className="pb-card flex min-h-[72px] w-full items-center gap-4 px-6 py-4 hover:bg-[var(--pb-surface-muted)]"
        >
          <Camera className="h-7 w-7 shrink-0 text-[#087F5B]" />
          <div>
            <div className="text-lg font-extrabold">4. {t(lang, 'scanBillShortcut')}</div>
            <div className="text-sm text-[var(--pb-text-secondary)]">
              {lang === 'hi'
                ? 'रसीद की फोटो खींचकर खर्च जोड़ें'
                : lang === 'gu'
                  ? 'બિલનો ફોટો પાડીને ખર્ચ ઉમેરો'
                  : lang === 'hg'
                    ? 'Bill ki photo le kar kharcha add karein'
                    : 'Take a photo of a bill to read items'}
            </div>
          </div>
        </Link>
      </section>
    </div>
  );
};
