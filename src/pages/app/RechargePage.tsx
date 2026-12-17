import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ExternalLink, Info, Plus, Smartphone, Trash2 } from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { useData } from '@/context/DataContext';
import { apiFetch } from '@/lib/api';
import { formatMoney, safeExternalUrl } from '@/lib/format';
import type { RechargePlan, TelecomOperator } from '@/types/domain';

interface OperatorInfo {
  operator: TelecomOperator;
  officialName: string;
  officialRechargeUrl: string;
  apiStatusNote: string;
}

const FALLBACK_OPERATORS: OperatorInfo[] = [
  {
    operator: 'Jio',
    officialName: 'Reliance Jio',
    officialRechargeUrl: 'https://www.jio.com/selfcare/plans/mobility/prepaid-plans-home/',
    apiStatusNote: 'Verify latest circle tariffs on jio.com before paying.',
  },
  {
    operator: 'Airtel',
    officialName: 'Bharti Airtel',
    officialRechargeUrl: 'https://www.airtel.in/recharge-online',
    apiStatusNote: 'Verify latest circle tariffs on airtel.in before paying.',
  },
  {
    operator: 'Vi',
    officialName: 'Vodafone Idea (Vi)',
    officialRechargeUrl: 'https://www.myvi.in/prepaid/best-prepaid-plans',
    apiStatusNote: 'Verify latest circle tariffs on myvi.in before paying.',
  },
  {
    operator: 'BSNL',
    officialName: 'BSNL Mobile',
    officialRechargeUrl: 'https://portal2.bsnl.in/myportal/tariffs.do?PREPAID',
    apiStatusNote: 'Verify state circle tariffs on BSNL portal before paying.',
  },
];

const COPY = {
  en: {
    back: 'Back to Home',
    title: 'Mobile Recharge Comparison',
    subtitle:
      'Compare ₹/day cost across Jio, Airtel, Vi, and BSNL plans and jump directly to official operator portals.',
    officialLink: 'Official Plans',
    addTitle: 'Add Plan to Compare',
    pricePh: 'Plan Price ₹',
    daysPh: 'Validity Days',
    dailyDataPh: 'Daily data (e.g. 1.5 GB/day)',
    totalDataPh: 'Total data (e.g. 42 GB)',
    callingPh: 'Calling (e.g. Unlimited Voice)',
    smsPh: 'SMS (e.g. 100 SMS/day)',
    addBtn: 'Add Plan',
    addedToast: 'Recharge plan added for comparison.',
    sortedNote:
      'Sorted by lowest daily cost (₹/day). Reference plans are manually maintained snapshots — always verify on official operator site.',
    all: 'ALL',
    operatorCol: 'Operator',
    priceCol: 'Price',
    validityCol: 'Validity',
    perDayCol: '₹ / Day',
    dataCol: 'Daily / Total Data',
    benefitsCol: 'Calling & SMS',
    sourceCol: 'Data Source',
    actionCol: 'Action',
    daysUnit: 'days',
    verify: 'Verify',
    verified: 'Verified',
  },
  hi: {
    back: 'होम पर वापस जाएं',
    title: 'मोबाइल रिचार्ज तुलना',
    subtitle:
      'Jio, Airtel, Vi और BSNL प्लान का प्रतिदिन खर्च (₹/दिन) देखें और सीधे आधिकारिक साइट पर जांचें।',
    officialLink: 'आधिकारिक प्लान',
    addTitle: 'तुलना के लिए प्लान जोड़ें',
    pricePh: 'प्लान की कीमत ₹',
    daysPh: 'वैधता (दिन)',
    dailyDataPh: 'रोज़ का डेटा (जैसे 1.5 GB/day)',
    totalDataPh: 'कुल डेटा (जैसे 42 GB)',
    callingPh: 'कॉलिंग (जैसे Unlimited Voice)',
    smsPh: 'SMS (जैसे 100 SMS/day)',
    addBtn: 'प्लान जोड़ें',
    addedToast: 'तुलना के लिए रिचार्ज प्लान जुड़ गया।',
    sortedNote:
      'सबसे कम प्रतिदिन खर्च (₹/दिन) के अनुसार क्रमबद्ध। संदर्भ प्लान मैन्युअल स्नैपशॉट हैं — भुगतान से पहले आधिकारिक साइट जांचें।',
    all: 'सभी',
    operatorCol: 'ऑपरेटर',
    priceCol: 'कीमत',
    validityCol: 'वैधता',
    perDayCol: '₹ / दिन',
    dataCol: 'डेटा',
    benefitsCol: 'कॉल व SMS',
    sourceCol: 'स्रोत',
    actionCol: 'विकल्प',
    daysUnit: 'दिन',
    verify: 'जांचें',
    verified: 'सत्यापित',
  },
  hg: {
    back: 'Home par wapas jaayein',
    title: 'Mobile Recharge Comparison',
    subtitle:
      'Jio, Airtel, Vi aur BSNL plans ka ₹/day kharch compare karein aur official portal par verify karein.',
    officialLink: 'Official Plans',
    addTitle: 'Compare Karne Ke Liye Plan Jodein',
    pricePh: 'Plan Price ₹',
    daysPh: 'Validity Days',
    dailyDataPh: 'Daily data (jaise 1.5 GB/day)',
    totalDataPh: 'Total data (jaise 42 GB)',
    callingPh: 'Calling (jaise Unlimited Voice)',
    smsPh: 'SMS (jaise 100 SMS/day)',
    addBtn: 'Plan Add Karein',
    addedToast: 'Recharge plan comparison mein add ho gaya.',
    sortedNote:
      'Sabse kam rozana kharch (₹/day) ke hisab se sorted. Reference plans manual snapshots hain — payment se pehle official site verify karein.',
    all: 'ALL',
    operatorCol: 'Operator',
    priceCol: 'Price',
    validityCol: 'Validity',
    perDayCol: '₹ / Day',
    dataCol: 'Data',
    benefitsCol: 'Calling & SMS',
    sourceCol: 'Data Source',
    actionCol: 'Action',
    daysUnit: 'days',
    verify: 'Verify',
    verified: 'Verified',
  },
} as const;

export const RechargePage: React.FC = () => {
  const { data, addRechargePlan, deleteRechargePlan, pushToast } = useData();
  const lang = data.profile.preferredLanguage;
  const copy = lang === 'gu' ? COPY.en : COPY[lang];
  const currency = data.profile.currency;

  const [operators, setOperators] = useState<OperatorInfo[]>(FALLBACK_OPERATORS);
  const [referencePlans, setReferencePlans] = useState<RechargePlan[]>([]);
  const [filterOp, setFilterOp] = useState<'ALL' | TelecomOperator>('ALL');

  const [operator, setOperator] = useState<TelecomOperator>('Jio');
  const [price, setPrice] = useState('');
  const [validityDays, setValidityDays] = useState('28');
  const [dailyData, setDailyData] = useState('');
  const [totalData, setTotalData] = useState('');
  const [callingBenefits, setCallingBenefits] = useState('Unlimited Voice');
  const [smsBenefits, setSmsBenefits] = useState('100 SMS/day');

  useEffect(() => {
    apiFetch<{ operators: OperatorInfo[]; referencePlans: RechargePlan[] }>('/api/recharge/operators')
      .then((res) => {
        if (res.operators?.length) setOperators(res.operators);
        if (res.referencePlans?.length) setReferencePlans(res.referencePlans);
      })
      .catch(() => {
        // Use fallback official links when API server is offline
      });
  }, []);

  const allPlans = useMemo(() => {
    const merged = [...data.rechargePlans, ...referencePlans];
    return merged
      .filter((p) => filterOp === 'ALL' || p.operator === filterOp)
      .sort((a, b) => a.price / a.validityDays - b.price / b.validityDays);
  }, [data.rechargePlans, referencePlans, filterOp]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const p = Number(price);
    const d = Number(validityDays);
    if (!Number.isFinite(p) || p <= 0 || !Number.isFinite(d) || d <= 0) return;
    const officialUrl = operators.find((o) => o.operator === operator)?.officialRechargeUrl;
    const res = await addRechargePlan({
      operator,
      price: p,
      validityDays: d,
      dailyData: dailyData.trim() || '—',
      totalData: totalData.trim() || '—',
      callingBenefits: callingBenefits.trim() || '—',
      smsBenefits: smsBenefits.trim() || '—',
      officialUrl,
      dataSource: 'User-entered',
    });
    if (!res.ok) return;
    setPrice('');
    setDailyData('');
    setTotalData('');
    pushToast(copy.addedToast, 'success');
  };

  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <Link
            to="/app"
            className="mb-2 inline-flex min-h-[48px] items-center gap-1.5 text-sm font-semibold text-brand-600 hover:underline dark:text-brand-300"
          >
            <ArrowLeft className="h-4 w-4" /> {copy.back}
          </Link>
          <h1 className="pb-screen-title">{copy.title}</h1>
          <p className="mt-1 text-sm text-[var(--pb-text-muted)]">{copy.subtitle}</p>
        </div>

        {/* Official Operator Links */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {operators.map((op) => {
            const safeUrl = safeExternalUrl(op.officialRechargeUrl);
            return (
              <div key={op.operator} className="pb-card space-y-2 p-4">
                <div className="flex items-center justify-between">
                  <span className="text-base font-bold">{op.officialName}</span>
                  <Smartphone className="h-5 w-5 text-brand-600" />
                </div>
                <p className="text-xs text-[var(--pb-text-muted)]">{op.apiStatusNote}</p>
                {safeUrl ? (
                  <a
                    href={safeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[48px] items-center gap-1.5 text-sm font-semibold text-brand-700 hover:underline dark:text-brand-300"
                  >
                    {op.operator} {copy.officialLink} <ExternalLink className="h-4 w-4" />
                  </a>
                ) : null}
              </div>
            );
          })}
        </div>

        {/* Add Custom Plan */}
        <form onSubmit={handleAdd} className="pb-card space-y-4 p-5 sm:p-6">
          <h2 className="pb-section-title">{copy.addTitle}</h2>
          <div className="grid gap-3 sm:grid-cols-3">
            <select
              value={operator}
              onChange={(e) => setOperator(e.target.value as TelecomOperator)}
              aria-label="Telecom Operator"
              className="pb-input"
            >
              <option value="Jio">Jio</option>
              <option value="Airtel">Airtel</option>
              <option value="Vi">Vi</option>
              <option value="BSNL">BSNL</option>
            </select>
            <input
              type="number"
              required
              min={1}
              step="0.01"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              placeholder={copy.pricePh}
              className="pb-input"
            />
            <input
              type="number"
              required
              min={1}
              step="1"
              value={validityDays}
              onChange={(e) => setValidityDays(e.target.value)}
              placeholder={copy.daysPh}
              className="pb-input"
            />
            <input
              type="text"
              value={dailyData}
              onChange={(e) => setDailyData(e.target.value)}
              placeholder={copy.dailyDataPh}
              className="pb-input"
            />
            <input
              type="text"
              value={totalData}
              onChange={(e) => setTotalData(e.target.value)}
              placeholder={copy.totalDataPh}
              className="pb-input"
            />
            <input
              type="text"
              value={callingBenefits}
              onChange={(e) => setCallingBenefits(e.target.value)}
              placeholder={copy.callingPh}
              className="pb-input"
            />
            <input
              type="text"
              value={smsBenefits}
              onChange={(e) => setSmsBenefits(e.target.value)}
              placeholder={copy.smsPh}
              className="pb-input sm:col-span-2"
            />
            <button type="submit" className="pb-btn-primary">
              <Plus className="h-5 w-5" /> {copy.addBtn}
            </button>
          </div>
        </form>

        {/* Plan Comparison Table */}
        <div className="pb-card space-y-4 p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2 text-xs text-[var(--pb-text-muted)]">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />
              <span>{copy.sortedNote}</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {(['ALL', 'Jio', 'Airtel', 'Vi', 'BSNL'] as const).map((op) => (
                <button
                  key={op}
                  type="button"
                  onClick={() => setFilterOp(op)}
                  className={`min-h-[48px] rounded-xl px-4 text-sm font-semibold transition ${
                    filterOp === op
                      ? 'bg-brand-600 text-white'
                      : 'border border-[var(--pb-border)] bg-[var(--pb-surface)] hover:bg-black/5 dark:hover:bg-white/5'
                  }`}
                >
                  {op === 'ALL' ? copy.all : op}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--pb-border)] text-xs uppercase text-[var(--pb-text-muted)]">
                  <th className="py-3 pr-3">{copy.operatorCol}</th>
                  <th className="py-3 pr-3">{copy.priceCol}</th>
                  <th className="py-3 pr-3">{copy.validityCol}</th>
                  <th className="py-3 pr-3">{copy.perDayCol}</th>
                  <th className="py-3 pr-3">{copy.dataCol}</th>
                  <th className="py-3 pr-3">{copy.benefitsCol}</th>
                  <th className="py-3 pr-3">{copy.sourceCol}</th>
                  <th className="py-3 text-right">{copy.actionCol}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--pb-border)]">
                {allPlans.map((plan) => {
                  const perDay = plan.price / Math.max(1, plan.validityDays);
                  const safeUrl = safeExternalUrl(plan.officialUrl);
                  return (
                    <tr key={plan.id}>
                      <td className="py-3 pr-3 font-bold">{plan.operator}</td>
                      <td className="py-3 pr-3 font-semibold">{formatMoney(plan.price, currency)}</td>
                      <td className="py-3 pr-3">
                        {plan.validityDays} {copy.daysUnit}
                      </td>
                      <td className="py-3 pr-3 font-bold text-brand-700 dark:text-brand-300">
                        {formatMoney(perDay, currency)}
                      </td>
                      <td className="py-3 pr-3 text-xs">
                        <div>{plan.dailyData || '—'}</div>
                        <div className="text-[var(--pb-text-muted)]">
                          Total: {plan.totalData || '—'}
                        </div>
                      </td>
                      <td className="py-3 pr-3 text-xs">
                        <div>{plan.callingBenefits || '—'}</div>
                        <div className="text-[var(--pb-text-muted)]">{plan.smsBenefits || '—'}</div>
                      </td>
                      <td className="py-3 pr-3 text-xs">
                        <span
                          className={`inline-block rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                            plan.isUserPlan
                              ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-900/50 dark:text-emerald-200'
                              : 'bg-amber-100 text-amber-900 dark:bg-amber-900/50 dark:text-amber-200'
                          }`}
                        >
                          {plan.dataSource}
                        </span>
                        <div className="mt-0.5 text-[11px] text-[var(--pb-text-muted)]">
                          {copy.verified} {plan.lastVerified}
                        </div>
                      </td>
                      <td className="whitespace-nowrap py-3 text-right">
                        <div className="inline-flex items-center gap-2">
                          {safeUrl ? (
                            <a
                              href={safeUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex min-h-[48px] items-center gap-1 px-2 text-xs font-semibold text-brand-700 hover:underline dark:text-brand-300"
                            >
                              {copy.verify} <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                          ) : null}
                          {plan.isUserPlan ? (
                            <button
                              type="button"
                              onClick={() => deleteRechargePlan(plan.id)}
                              aria-label="Delete plan"
                              className="flex min-h-[48px] min-w-[48px] items-center justify-center rounded-xl text-[#C2413B] hover:bg-red-50 dark:hover:bg-red-950/40"
                            >
                              <Trash2 className="h-5 w-5" />
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </AppShell>
  );
};
