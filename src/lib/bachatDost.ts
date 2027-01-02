import { optimizeSmartBasket } from '@shared/smartBasket';
import type { AppDataState, LanguageCode } from '@/types/domain';
import {
  compareExpensesLatestFirst,
  currentMonthPrefix,
  DEFAULT_TIMEZONE,
  formatMoneyClean,
  todayIso,
} from './format';
import {
  computeMonthlyFinancialSummary,
  computeNoSpendDays,
  fromPaise,
  toPaise,
} from './finance';
import { resolveDashboardSections } from './dashboardPrefs';

export interface BachatDostInsight {
  id: string;
  tone: 'info' | 'warning' | 'positive';
  title: string;
  message: string;
  calculationSource: string;
  actionLabel: string;
  actionTo: string;
}

function shiftMonth(monthPrefix: string, delta: number): string {
  const [yStr, mStr] = monthPrefix.split('-');
  const y = Number(yStr) || new Date().getFullYear();
  const m = (Number(mStr) || 1) - 1;
  const dt = new Date(Date.UTC(y, m + delta, 15));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
}

/**
 * Rule-based Indian household saving assistant ("Bachat Dost").
 * Operates strictly on real user data — compares equivalent time periods,
 * never fabricates savings, never shames, and never offers investment advice.
 */
export function generateBachatDostInsights(
  data: AppDataState,
  lang: LanguageCode = data.profile.preferredLanguage,
  todayOverride?: string,
): BachatDostInsight[] {
  const tz = data.profile.timezone || DEFAULT_TIMEZONE;
  const today = todayOverride || todayIso(tz);
  const curMonth = today.slice(0, 7) || currentMonthPrefix(tz);
  const prevMonth = shiftMonth(curMonth, -1);
  const dayOfMonth = Number(today.slice(8, 10)) || 1;
  const currency = data.profile.currency;
  const dismissed = new Set(data.profile.dismissedInsights ?? []);
  const showSuggestedDailySpend = resolveDashboardSections(
    data.profile.dashboardSections,
    data.profile.simpleMode,
  ).showSuggestedDailySpend;

  const summary = computeMonthlyFinancialSummary({
    monthPrefix: curMonth,
    expenses: data.expenses,
    incomes: data.incomes,
    goals: data.goals,
    profile: data.profile,
    today,
  });

  const insights: BachatDostInsight[] = [];

  // 1. Potential duplicate expense check (same amount & category within 24h)
  const sortedExps = data.expenses
    .filter((e) => (e.transactionType ?? 'expense') === 'expense' && e.date.startsWith(curMonth))
    .sort((a, b) => compareExpensesLatestFirst(a, b, data.profile.timezone || DEFAULT_TIMEZONE));

  for (let i = 0; i < Math.min(sortedExps.length, 40); i++) {
    const a = sortedExps[i];
    const b = sortedExps[i + 1];
    if (!b) continue;
    const dayDiff = Math.abs(
      (new Date(`${a.date}T12:00:00Z`).getTime() - new Date(`${b.date}T12:00:00Z`).getTime()) /
        (1000 * 60 * 60 * 24),
    );
    if (
      dayDiff <= 1 &&
      a.category === b.category &&
      toPaise(a.amount) === toPaise(b.amount) &&
      a.description.trim().toLowerCase() === b.description.trim().toLowerCase()
    ) {
      const id = `dup-${curMonth}-${a.id}`;
      insights.push({
        id,
        tone: 'warning',
        title:
          lang === 'hi'
            ? 'दोहराया गया खर्च जांचें'
            : lang === 'gu'
              ? 'ડુપ્લિકેટ ખર્ચ તપાસો'
              : lang === 'hg'
                ? 'Duplicate entry check karein'
                : 'Possible duplicate entry',
        message:
          lang === 'hi'
            ? `"${a.description}" (${formatMoneyClean(a.amount, currency)}) ${a.date} के आसपास दो बार दर्ज दिख रहा है।`
            : lang === 'gu'
              ? `"${a.description}" (${formatMoneyClean(a.amount, currency)}) ${a.date} આસપાસ બે વાર નોંધાયેલો દેખાય છે.`
              : lang === 'hg'
                ? `"${a.description}" (${formatMoneyClean(a.amount, currency)}) ${a.date} ke aas-paas do baar dikh raha hai.`
                : `"${a.description}" (${formatMoneyClean(a.amount, currency)}) appears twice around ${a.date}.`,
        calculationSource: 'Expense ledger duplicate check',
        actionLabel:
          lang === 'hi' ? 'खर्च जांचें' : lang === 'gu' ? 'ખર્ચ તપાસો' : lang === 'hg' ? 'Expenses dekhein' : 'Review expenses',
        actionTo: '/app/expenses',
      });
      break;
    }
  }

  // 2. Budget pace alerts at 50%, 80%, 100%+ & daily safe spending guidance
  if (summary.budgetAmount > 0 && summary.netExpenses > 0) {
    const pct = Math.round((summary.netExpenses / summary.budgetAmount) * 100);
    if (pct >= 100) {
      insights.push({
        id: `budget-pct-${curMonth}-100`,
        tone: 'warning',
        title:
          lang === 'hi'
            ? `बजट 100% पूरा (${pct}%)`
            : lang === 'gu'
              ? `બજેટ 100% પૂર્ણ (${pct}%)`
              : `Budget limit reached (${pct}%)`,
        message:
          lang === 'hi'
            ? `इस महीने आपने अपने ${formatMoneyClean(summary.budgetAmount, currency)} बजट में से ${formatMoneyClean(summary.netExpenses, currency)} खर्च किए हैं।`
            : lang === 'gu'
              ? `આ મહિને તમે તમારા ${formatMoneyClean(summary.budgetAmount, currency)} બજેટમાંથી ${formatMoneyClean(summary.netExpenses, currency)} ખર્ચ્યા છે.`
              : lang === 'hg'
                ? `Is mahine aapne ${formatMoneyClean(summary.budgetAmount, currency)} budget mein se ${formatMoneyClean(summary.netExpenses, currency)} kharch kiye hain.`
                : `You have spent ${formatMoneyClean(summary.netExpenses, currency)} against your ${formatMoneyClean(summary.budgetAmount, currency)} monthly budget.`,
        calculationSource: `Spent ${formatMoneyClean(summary.netExpenses, currency)} ÷ Budget ${formatMoneyClean(summary.budgetAmount, currency)} = ${pct}%`,
        actionLabel:
          lang === 'hi' ? 'बजट देखें' : lang === 'gu' ? 'બજેટ જુઓ' : lang === 'hg' ? 'Budget dekhein' : 'Review budget',
        actionTo: '/app/expenses',
      });
    } else if (pct >= 80) {
      insights.push({
        id: `budget-pct-${curMonth}-80`,
        tone: 'warning',
        title:
          lang === 'hi'
            ? `बजट का ${pct}% उपयोग हो चुका है`
            : lang === 'gu'
              ? `બજેટનો ${pct}% ઉપયોગ થઈ ગયો છે`
              : lang === 'hg'
                ? `Monthly budget ka ${pct}% complete ho gaya`
                : `${pct}% of monthly budget used`,
        message: showSuggestedDailySpend
          ? lang === 'hi'
            ? `आपने बजट का ${pct}% खर्च किया है। बाकी ${summary.daysRemaining} दिनों में रोज़ ${formatMoneyClean(summary.suggestedDailyLimit ?? 0, currency)} तक सीमित रखें।`
            : lang === 'gu'
              ? `તમે બજેટનો ${pct}% ખર્ચ કર્યો છે. બાકીના ${summary.daysRemaining} દિવસમાં રોજ ${formatMoneyClean(summary.suggestedDailyLimit ?? 0, currency)} સુધી મર્યાદિત રાખો.`
              : lang === 'hg'
                ? `Aapka budget ${pct}% complete ho gaya hai. Baaki ${summary.daysRemaining} din roz ${formatMoneyClean(summary.suggestedDailyLimit ?? 0, currency)} tak kharch rakhna safe rahega.`
                : `You have reached ${pct}% of your monthly budget. Keeping daily spend within ${formatMoneyClean(summary.suggestedDailyLimit ?? 0, currency)} for the next ${summary.daysRemaining} days keeps you on track.`
          : lang === 'hi'
            ? `आपने बजट का ${pct}% खर्च किया है। इस महीने ${formatMoneyClean(summary.remainingBudget, currency)} बाकी हैं (${summary.daysRemaining} दिन शेष)।`
            : lang === 'gu'
              ? `તમે બજેટનો ${pct}% ખર્ચ કર્યો છે. આ મહિને ${formatMoneyClean(summary.remainingBudget, currency)} બાકી છે (${summary.daysRemaining} દિવસ બાકી).`
              : lang === 'hg'
                ? `Aapka budget ${pct}% complete ho gaya hai. Is mahine ${formatMoneyClean(summary.remainingBudget, currency)} baaki hain (${summary.daysRemaining} din bache hain).`
                : `You have reached ${pct}% of your monthly budget with ${formatMoneyClean(summary.remainingBudget, currency)} remaining (${summary.daysRemaining} days left).`,
        calculationSource: `Spent ${formatMoneyClean(summary.netExpenses, currency)} / Budget ${formatMoneyClean(summary.budgetAmount, currency)} (${pct}%)`,
        actionLabel: lang === 'hi' ? 'बजट देखें' : lang === 'gu' ? 'બજેટ જુઓ' : lang === 'hg' ? 'Budget dekhein' : 'View budget',
        actionTo: '/app/expenses',
      });
    } else if (pct >= 50) {
      insights.push({
        id: `budget-pct-${curMonth}-50`,
        tone: 'info',
        title:
          lang === 'hi'
            ? `आधा बजट उपयोग (${pct}%)`
            : lang === 'gu'
              ? `અડધું બજેટ વપરાયું (${pct}%)`
              : lang === 'hg'
                ? `Monthly budget ka ${pct}% use hua`
                : `Halfway through budget (${pct}%)`,
        message: showSuggestedDailySpend
          ? lang === 'hi'
            ? `आपने अपने बजट का ${pct}% खर्च कर दिया है। बाकी ${summary.daysRemaining} दिनों के लिए रोज़ ${formatMoneyClean(summary.suggestedDailyLimit ?? 0, currency)} उपलब्ध हैं।`
            : lang === 'gu'
              ? `તમે તમારા બજેટનો ${pct}% ખર્ચ કર્યો છે. બાકીના ${summary.daysRemaining} દિવસ માટે રોજ ${formatMoneyClean(summary.suggestedDailyLimit ?? 0, currency)} ઉપલબ્ધ છે.`
              : lang === 'hg'
                ? `Aapne budget ka ${pct}% use kar liya hai. Baaki ${summary.daysRemaining} din ke liye roz ${formatMoneyClean(summary.suggestedDailyLimit ?? 0, currency)} available hain.`
                : `You have used ${pct}% of your monthly budget with ${formatMoneyClean(summary.remainingBudget, currency)} left (${formatMoneyClean(summary.suggestedDailyLimit ?? 0, currency)}/day for ${summary.daysRemaining} days).`
          : lang === 'hi'
            ? `आपने अपने बजट का ${pct}% खर्च कर दिया है। ${formatMoneyClean(summary.remainingBudget, currency)} बाकी हैं।`
            : lang === 'gu'
              ? `તમે તમારા બજેટનો ${pct}% ખર્ચ કર્યો છે. ${formatMoneyClean(summary.remainingBudget, currency)} બાકી છે.`
              : lang === 'hg'
                ? `Aapne budget ka ${pct}% use kar liya hai. ${formatMoneyClean(summary.remainingBudget, currency)} baaki hain.`
                : `You have used ${pct}% of your monthly budget with ${formatMoneyClean(summary.remainingBudget, currency)} left.`,
        calculationSource: showSuggestedDailySpend
          ? `${formatMoneyClean(summary.remainingBudget, currency)} left ÷ ${summary.daysRemaining} days`
          : `Spent ${formatMoneyClean(summary.netExpenses, currency)} / Budget ${formatMoneyClean(summary.budgetAmount, currency)} (${pct}%)`,
        actionLabel: lang === 'hi' ? 'रिपोर्ट देखें' : lang === 'gu' ? 'રિપોર્ટ જુઓ' : lang === 'hg' ? 'Reports dekhein' : 'View reports',
        actionTo: '/app/reports',
      });
    } else if (
      showSuggestedDailySpend &&
      summary.suggestedDailyLimit !== null &&
      summary.suggestedDailyLimit > 0
    ) {
      const id = `daily-pace-${curMonth}-${today}`;
      insights.push({
        id,
        tone: 'info',
        title:
          lang === 'hi'
            ? 'आज की सुरक्षित खर्च सीमा'
            : lang === 'gu'
              ? 'આજની સુરક્ષિત ખર્ચ મર્યાદા'
              : lang === 'hg'
                ? 'Aaj ki safe kharch limit'
                : 'Safe daily spending guide',
        message:
          lang === 'hi'
            ? `बजट के हिसाब से आज ${formatMoneyClean(summary.suggestedDailyLimit, currency)} तक खर्च कर सकते हैं (${summary.daysRemaining} दिन बाकी)।`
            : lang === 'gu'
              ? `બજેટ મુજબ આજે ${formatMoneyClean(summary.suggestedDailyLimit, currency)} સુધી ખર્ચ કરી શકો છો (${summary.daysRemaining} દિવસ બાકી).`
              : lang === 'hg'
                ? `Aaj aap apne budget ke hisaab se ${formatMoneyClean(summary.suggestedDailyLimit, currency)} kharch kar sakte hain (${summary.daysRemaining} din baaki).`
                : `Based on your remaining budget, you can spend up to ${formatMoneyClean(summary.suggestedDailyLimit, currency)} today over the remaining ${summary.daysRemaining} days.`,
        calculationSource: `${formatMoneyClean(summary.remainingBudget, currency)} left ÷ ${summary.daysRemaining} days`,
        actionLabel:
          lang === 'hi' ? 'रिपोर्ट देखें' : lang === 'gu' ? 'રિપોર્ટ જુઓ' : lang === 'hg' ? 'Reports dekhein' : 'View reports',
        actionTo: '/app/reports',
      });
    }
  }

  // 2b. Category-level 50% / 80% / 100% budget alerts
  for (const cat of data.categories) {
    if (!cat.monthlyLimit || cat.monthlyLimit <= 0) continue;
    const spent = summary.categoryTotals.find((c) => c.category === cat.name)?.amount ?? 0;
    const catPct = Math.round((spent / cat.monthlyLimit) * 100);
    if (catPct >= 80) {
      insights.push({
        id: `cat-limit-${curMonth}-${cat.name}-${catPct >= 100 ? '100' : '80'}`,
        tone: 'warning',
        title: `${cat.name}: ${catPct}% budget used`,
        message:
          lang === 'hg'
            ? `Aapka ${cat.name} budget ${catPct}% complete ho gaya hai (${formatMoneyClean(spent, currency)} / ${formatMoneyClean(cat.monthlyLimit, currency)}).`
            : lang === 'hi'
              ? `आपका ${cat.name} बजट ${catPct}% पूरा हो गया (${formatMoneyClean(spent, currency)} / ${formatMoneyClean(cat.monthlyLimit, currency)}).`
              : lang === 'gu'
                ? `તમારું ${cat.name} બજેટ ${catPct}% વપરાયું છે (${formatMoneyClean(spent, currency)} / ${formatMoneyClean(cat.monthlyLimit, currency)}).`
                : `Your ${cat.name} budget is ${catPct}% used (${formatMoneyClean(spent, currency)} of ${formatMoneyClean(cat.monthlyLimit, currency)}).`,
        calculationSource: `${cat.name} spent ÷ category monthly limit`,
        actionLabel: 'Check category',
        actionTo: '/app/expenses',
      });
      break;
    }
  }

  // 2c. No-spend days tracker
  const noSpend = computeNoSpendDays(curMonth, data.expenses, today);
  if (noSpend.elapsedDays >= 3 && noSpend.noSpendDays > 0) {
    insights.push({
      id: `nospend-${curMonth}-${noSpend.noSpendDays}`,
      tone: 'positive',
      title: `${noSpend.noSpendDays} No-Spend Day${noSpend.noSpendDays === 1 ? '' : 's'} this month`,
      message:
        lang === 'hg'
          ? `Is mahine ${noSpend.elapsedDays} dinon mein se ${noSpend.noSpendDays} din zero kharcha raha.`
          : lang === 'hi'
            ? `इस महीने ${noSpend.elapsedDays} दिनों में से ${noSpend.noSpendDays} दिन कोई खर्च नहीं हुआ।`
            : lang === 'gu'
              ? `આ મહિને ${noSpend.elapsedDays} દિવસોમાંથી ${noSpend.noSpendDays} દિવસ કોઈ ખર્ચ થયો નથી.`
              : `You had ${noSpend.noSpendDays} zero-expense day${noSpend.noSpendDays === 1 ? '' : 's'} out of ${noSpend.elapsedDays} elapsed days this month.`,
      calculationSource: `${noSpend.elapsedDays} elapsed days − ${noSpend.spendingDays} spending days`,
      actionLabel: 'View calendar',
      actionTo: '/app/reports',
    });
  }

  // 3. Equivalent time-period Category comparison (Day 1..dayOfMonth of this month vs Day 1..dayOfMonth of last month)
  const curPeriodCatPaise = new Map<string, number>();
  const prevPeriodCatPaise = new Map<string, number>();
  const prevCutoffDay = `${prevMonth}-${String(dayOfMonth).padStart(2, '0')}`;

  for (const exp of data.expenses) {
    if ((exp.transactionType ?? 'expense') !== 'expense') continue;
    if (exp.date.startsWith(curMonth) && exp.date <= today) {
      curPeriodCatPaise.set(
        exp.category,
        (curPeriodCatPaise.get(exp.category) ?? 0) + toPaise(exp.amount),
      );
    } else if (exp.date.startsWith(prevMonth) && exp.date <= prevCutoffDay) {
      prevPeriodCatPaise.set(
        exp.category,
        (prevPeriodCatPaise.get(exp.category) ?? 0) + toPaise(exp.amount),
      );
    }
  }

  for (const [cat, curP] of curPeriodCatPaise.entries()) {
    const prevP = prevPeriodCatPaise.get(cat) ?? 0;
    if (prevP > 0 && curP < prevP - 10000) {
      const saved = fromPaise(prevP - curP);
      const id = `cat-down-${curMonth}-${cat}`;
      insights.push({
        id,
        tone: 'positive',
        title:
          lang === 'hi'
            ? `${cat} में बढ़िया बचत`
            : lang === 'gu'
              ? `${cat} માં સરસ બચત`
              : lang === 'hg'
                ? `${cat} mein achi bachat`
                : `Spending down in ${cat}`,
        message:
          lang === 'hi'
            ? `पिछले महीने की इसी अवधि (1–${dayOfMonth} तारीख) की तुलना में आपने ${cat} में ${formatMoneyClean(saved, currency)} कम खर्च किए।`
            : lang === 'gu'
              ? `ગયા મહિનાના સમાન સમયગાળા (1–${dayOfMonth} તારીખ) કરતાં તમે ${cat} માં ${formatMoneyClean(saved, currency)} ઓછા ખર્ચ્યા.`
              : lang === 'hg'
                ? `Pichhle mahine ke pehle ${dayOfMonth} din ke mukable aapne ${cat} mein ${formatMoneyClean(saved, currency)} kam kharch kiye.`
                : `Compared to days 1–${dayOfMonth} of last month, you spent ${formatMoneyClean(saved, currency)} less on ${cat}.`,
        calculationSource: `Days 1–${dayOfMonth}: ${formatMoneyClean(fromPaise(curP), currency)} vs ${formatMoneyClean(fromPaise(prevP), currency)} last month`,
        actionLabel:
          lang === 'hi' ? 'विवरण देखें' : lang === 'gu' ? 'વિગત જુઓ' : lang === 'hg' ? 'Details dekhein' : 'See breakdown',
        actionTo: '/app/reports',
      });
      break;
    } else if (prevP > 0 && curP > prevP + 15000) {
      const diff = fromPaise(curP - prevP);
      const id = `cat-up-${curMonth}-${cat}`;
      insights.push({
        id,
        tone: 'info',
        title:
          lang === 'hi'
            ? `${cat} खर्च बढ़ा है`
            : lang === 'gu'
              ? `${cat} ખર્ચ વધ્યો છે`
              : lang === 'hg'
                ? `${cat} ka kharcha badha hai`
                : `${cat} spending increased`,
        message:
          lang === 'hi'
            ? `पिछले महीने की इसी अवधि (1–${dayOfMonth} तारीख) के मुकाबले ${cat} का खर्च ${formatMoneyClean(diff, currency)} बढ़ा है।`
            : lang === 'gu'
              ? `ગયા મહિનાના સમાન સમયગાળા (1–${dayOfMonth} તારીખ) કરતાં ${cat} નો ખર્ચ ${formatMoneyClean(diff, currency)} વધ્યો છે.`
              : lang === 'hg'
                ? `Pichhle mahine ke pehle ${dayOfMonth} din ke mukable ${cat} ka kharcha ${formatMoneyClean(diff, currency)} badh gaya hai.`
                : `Compared to days 1–${dayOfMonth} of last month, ${cat} spending is up by ${formatMoneyClean(diff, currency)}.`,
        calculationSource: `Days 1–${dayOfMonth}: ${formatMoneyClean(fromPaise(curP), currency)} vs ${formatMoneyClean(fromPaise(prevP), currency)} last month`,
        actionLabel:
          lang === 'hi' ? 'खर्च देखें' : lang === 'gu' ? 'ખર્ચ જુઓ' : lang === 'hg' ? 'Expenses dekhein' : 'Check expenses',
        actionTo: '/app/expenses',
      });
      break;
    }
  }

  // 4. Upcoming bills due in next 7 days
  const upcomingBills = data.billReminders
    .filter((b) => !b.isPaid && b.dueDate >= today)
    .filter((b) => {
      const diff = Math.ceil(
        (new Date(`${b.dueDate}T12:00:00Z`).getTime() - new Date(`${today}T12:00:00Z`).getTime()) /
          (1000 * 60 * 60 * 24),
      );
      return diff >= 0 && diff <= 7;
    })
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));

  if (upcomingBills.length > 0) {
    const nextBill = upcomingBills[0];
    insights.push({
      id: `bill-due-${nextBill.id}-${nextBill.dueDate}`,
      tone: 'warning',
      title:
        lang === 'hi'
          ? 'आने वाला बिल रिमाइंडर'
          : lang === 'gu'
            ? 'આવતું બિલ રિમાઇન્ડર'
            : lang === 'hg'
              ? 'Aane wala bill yaad rakhein'
              : 'Upcoming bill due soon',
      message:
        lang === 'hi'
          ? `${nextBill.title} (${formatMoneyClean(nextBill.amount, currency)}) की अंतिम तारीख ${nextBill.dueDate} है।`
          : lang === 'gu'
            ? `${nextBill.title} (${formatMoneyClean(nextBill.amount, currency)}) ની અંતિમ તારીખ ${nextBill.dueDate} છે.`
            : lang === 'hg'
              ? `${nextBill.title} (${formatMoneyClean(nextBill.amount, currency)}) ki due date ${nextBill.dueDate} hai.`
              : `${nextBill.title} (${formatMoneyClean(nextBill.amount, currency)}) is due on ${nextBill.dueDate}.`,
      calculationSource: 'Bills & Reminders schedule',
      actionLabel:
        lang === 'hi' ? 'बिल खोलें' : lang === 'gu' ? 'બિલ જુઓ' : lang === 'hg' ? 'Bills dekhein' : 'Manage bills',
      actionTo: '/app/bills',
    });
  }

  // 5. Smart Basket grocery saving opportunity (strictly labeled as potential)
  const activeList = data.shoppingLists[0];
  if (activeList) {
    const items = data.shoppingItems.filter((it) => it.listId === activeList.id && !it.purchased);
    if (items.length > 0) {
      const res = optimizeSmartBasket({
        items: items.map((it) => ({
          id: it.id,
          name: it.name,
          quantity: it.quantity,
          unit: it.unit,
        })),
        quotes: data.priceQuotes,
        storeConfigs: data.storeConfigs,
      });
      if (res.status === 'ok' && res.estimatedSavingsVsWorstSingleStore > 0 && res.recommendedBasket) {
        insights.push({
          id: `basket-save-${curMonth}-${Math.round(res.estimatedSavingsVsWorstSingleStore)}`,
          tone: 'positive',
          title:
            lang === 'hi'
              ? 'राशन में बचत का अवसर'
              : lang === 'gu'
                ? 'કરિયાણામાં બચતની તક'
                : lang === 'hg'
                  ? 'Grocery par bachat ka mauka'
                  : 'Grocery savings opportunity',
          message:
            lang === 'hi'
              ? `आपकी राशन लिस्ट में ${res.recommendedBasket.label} चुनने से अनुमानित ${formatMoneyClean(res.estimatedSavingsVsWorstSingleStore, currency)} तक की बचत हो सकती है।`
              : lang === 'gu'
                ? `તમારી કરિયાણાની યાદીમાં ${res.recommendedBasket.label} પસંદ કરવાથી અંદાજે ${formatMoneyClean(res.estimatedSavingsVsWorstSingleStore, currency)} ની બચત થઈ શકે છે.`
                : lang === 'hg'
                  ? `Aapki grocery list mein ${res.recommendedBasket.label} choose karne se lagbhag ${formatMoneyClean(res.estimatedSavingsVsWorstSingleStore, currency)} bachat ho sakti hai.`
                  : `Choosing ${res.recommendedBasket.label} for your grocery list could save an estimated ${formatMoneyClean(res.estimatedSavingsVsWorstSingleStore, currency)} vs the highest single-store total.`,
          calculationSource: 'Smart Basket comparison of entered quotes',
          actionLabel:
            lang === 'hi' ? 'तुलना देखें' : lang === 'gu' ? 'સરખામણી જુઓ' : lang === 'hg' ? 'Compare dekhein' : 'Compare basket',
          actionTo: '/app/compare',
        });
      }
    }
  }

  // 6. Active Saving Goal progress or encouraging micro-saving arithmetic
  const activeGoal = data.goals.find((g) => g.status === 'active');
  if (activeGoal) {
    const remaining = Math.max(0, activeGoal.targetAmount - activeGoal.savedAmount);
    const pct = Math.min(100, Math.round((activeGoal.savedAmount / Math.max(1, activeGoal.targetAmount)) * 100));
    insights.push({
      id: `goal-nudge-${activeGoal.id}-${pct}`,
      tone: 'positive',
      title: `${activeGoal.title} (${pct}%)`,
      message:
        lang === 'hi'
          ? `आपने ${formatMoneyClean(activeGoal.savedAmount, currency)} जमा कर लिए हैं। लक्ष्य पूरा करने के लिए ${formatMoneyClean(remaining, currency)} बाकी हैं।`
          : lang === 'gu'
            ? `તમે ${formatMoneyClean(activeGoal.savedAmount, currency)} બચાવ્યા છે. લક્ષ્ય પૂર્ણ કરવા ${formatMoneyClean(remaining, currency)} બાકી છે.`
            : lang === 'hg'
              ? `Aapne ${formatMoneyClean(activeGoal.savedAmount, currency)} save kar liye hain. Goal poora karne ke liye ${formatMoneyClean(remaining, currency)} baaki hain.`
              : `You have saved ${formatMoneyClean(activeGoal.savedAmount, currency)} so far — ${formatMoneyClean(remaining, currency)} remaining to reach your goal.`,
      calculationSource: 'Saving Goals progress',
      actionLabel:
        lang === 'hi' ? 'लक्ष्य देखें' : lang === 'gu' ? 'લક્ષ્ય જુઓ' : lang === 'hg' ? 'Goal update karein' : 'Open goals',
      actionTo: '/app/goals',
    });
  } else {
    insights.push({
      id: `micro-save-tip-${curMonth}`,
      tone: 'info',
      title:
        lang === 'hi'
          ? 'छोटी बचत से बड़ा लक्ष्य'
          : lang === 'gu'
            ? 'નાની બચતથી મોટું લક્ષ્ય'
            : lang === 'hg'
              ? 'Roz ki chhoti bachat'
              : 'Small daily savings add up',
      message:
        lang === 'hi'
          ? 'अगर आप रोज़ ₹30 बचाते हैं, तो 30 दिन में ₹900 और 1 साल में ₹10,950 बचा सकते हैं।'
          : lang === 'gu'
            ? 'જો તમે રોજ ₹30 બચાવો છો, તો 30 દિવસમાં ₹900 અને 1 વર્ષમાં ₹10,950 બચાવી શકો છો.'
            : lang === 'hg'
              ? 'Agar aap roz ₹30 bachate hain, to 30 din mein ₹900 bacha sakte hain.'
              : 'Saving just ₹30 a day adds up to ₹900 in 30 days — a simple start for an emergency or festival goal.',
      calculationSource: '₹30 × 30 days = ₹900',
      actionLabel:
        lang === 'hi' ? 'लक्ष्य बनाएं' : lang === 'gu' ? 'લક્ષ્ય બનાવો' : lang === 'hg' ? 'Goal banayein' : 'Create a goal',
      actionTo: '/app/goals',
    });
  }

  return insights.filter((ins) => !dismissed.has(ins.id));
}
