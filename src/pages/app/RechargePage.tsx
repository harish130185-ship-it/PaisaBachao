import React, { useEffect, useMemo, useState } from 'react';
import { ExternalLink, Info, Plus, Smartphone, Trash2 } from 'lucide-react';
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

export const RechargePage: React.FC = () => {
  const { data, addRechargePlan, deleteRechargePlan, pushToast } = useData();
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
    pushToast('Recharge plan added for comparison.', 'success');
  };

  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold">Mobile Recharge Comparison</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Compare ₹/day cost across Jio, Airtel, Vi, and BSNL plans and jump directly to official operator portals.
          </p>
        </div>

        {/* Official Operator Links */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {operators.map((op) => {
            const safeUrl = safeExternalUrl(op.officialRechargeUrl);
            return (
              <div key={op.operator} className="pb-card p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-base">{op.officialName}</span>
                  <Smartphone className="h-4 w-4 text-brand-600" />
                </div>
                <p className="text-xs text-slate-500">{op.apiStatusNote}</p>
                {safeUrl ? (
                  <a
                    href={safeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-700 hover:underline dark:text-brand-300"
                  >
                    Official {op.operator} Plans <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                ) : null}
              </div>
            );
          })}
        </div>

        {/* Add Custom Plan */}
        <form onSubmit={handleAdd} className="pb-card p-6 space-y-4">
          <h2 className="text-lg font-bold">Add Plan to Compare</h2>
          <div className="grid gap-3 sm:grid-cols-3">
            <select
              value={operator}
              onChange={(e) => setOperator(e.target.value as TelecomOperator)}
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
              placeholder="Plan Price ₹"
              className="pb-input"
            />
            <input
              type="number"
              required
              min={1}
              step="1"
              value={validityDays}
              onChange={(e) => setValidityDays(e.target.value)}
              placeholder="Validity Days"
              className="pb-input"
            />
            <input
              type="text"
              value={dailyData}
              onChange={(e) => setDailyData(e.target.value)}
              placeholder="Daily data (e.g. 1.5 GB/day)"
              className="pb-input"
            />
            <input
              type="text"
              value={totalData}
              onChange={(e) => setTotalData(e.target.value)}
              placeholder="Total data (e.g. 42 GB)"
              className="pb-input"
            />
            <input
              type="text"
              value={callingBenefits}
              onChange={(e) => setCallingBenefits(e.target.value)}
              placeholder="Calling (e.g. Unlimited Voice)"
              className="pb-input"
            />
            <input
              type="text"
              value={smsBenefits}
              onChange={(e) => setSmsBenefits(e.target.value)}
              placeholder="SMS (e.g. 100 SMS/day)"
              className="pb-input sm:col-span-2"
            />
            <button type="submit" className="pb-btn-primary">
              <Plus className="h-4 w-4" /> Add Plan
            </button>
          </div>
        </form>

        {/* Plan Comparison Table */}
        <div className="pb-card p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
              <Info className="h-4 w-4 text-brand-600 shrink-0" />
              <span>
                Sorted by lowest daily cost (₹/day). Reference plans are manually maintained snapshots — always verify on official operator site.
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(['ALL', 'Jio', 'Airtel', 'Vi', 'BSNL'] as const).map((op) => (
                <button
                  key={op}
                  type="button"
                  onClick={() => setFilterOp(op)}
                  className={`min-h-[44px] rounded-xl px-3.5 text-xs font-semibold ${
                    filterOp === op
                      ? 'bg-brand-600 text-white'
                      : 'border border-slate-300 dark:border-slate-700'
                  }`}
                >
                  {op}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs uppercase text-slate-500 dark:border-slate-800">
                  <th className="py-2.5 pr-3">Operator</th>
                  <th className="py-2.5 pr-3">Price</th>
                  <th className="py-2.5 pr-3">Validity</th>
                  <th className="py-2.5 pr-3">₹ / Day</th>
                  <th className="py-2.5 pr-3">Daily / Total Data</th>
                  <th className="py-2.5 pr-3">Calling & SMS</th>
                  <th className="py-2.5 pr-3">Data Source</th>
                  <th className="py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {allPlans.map((plan) => {
                  const perDay = plan.price / Math.max(1, plan.validityDays);
                  const safeUrl = safeExternalUrl(plan.officialUrl);
                  return (
                    <tr key={plan.id}>
                      <td className="py-3 pr-3 font-bold">{plan.operator}</td>
                      <td className="py-3 pr-3 font-semibold">{formatMoney(plan.price, currency)}</td>
                      <td className="py-3 pr-3">{plan.validityDays} days</td>
                      <td className="py-3 pr-3 font-bold text-brand-700 dark:text-brand-300">
                        {formatMoney(perDay, currency)}
                      </td>
                      <td className="py-3 pr-3 text-xs">
                        <div>{plan.dailyData || '—'}</div>
                        <div className="text-slate-500">Total: {plan.totalData || '—'}</div>
                      </td>
                      <td className="py-3 pr-3 text-xs">
                        <div>{plan.callingBenefits || '—'}</div>
                        <div className="text-slate-500">{plan.smsBenefits || '—'}</div>
                      </td>
                      <td className="py-3 pr-3 text-xs">
                        <span
                          className={`inline-block rounded-md px-2 py-0.5 text-[10px] font-semibold ${
                            plan.isUserPlan
                              ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-900/50 dark:text-emerald-200'
                              : 'bg-amber-100 text-amber-900 dark:bg-amber-900/50 dark:text-amber-200'
                          }`}
                        >
                          {plan.dataSource}
                        </span>
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          Verified {plan.lastVerified}
                        </div>
                      </td>
                      <td className="py-3 text-right whitespace-nowrap">
                        {safeUrl ? (
                          <a
                            href={safeUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="mr-2 inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline"
                          >
                            Verify <ExternalLink className="h-3 w-3" />
                          </a>
                        ) : null}
                        {plan.isUserPlan ? (
                          <button
                            type="button"
                            onClick={() => deleteRechargePlan(plan.id)}
                            aria-label="Delete plan"
                            className="rounded-lg p-1 text-red-500 hover:bg-red-50"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        ) : null}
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
