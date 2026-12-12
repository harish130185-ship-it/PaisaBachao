import React from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatMoney } from '@/lib/format';
import type { CurrencyCode } from '@/types/domain';

const COLORS = ['#075b40', '#16865c', '#2ea876', '#0f766e', '#d97706', '#2563eb', '#7c3aed', '#64748b'];

export const CategoryBreakdownChart: React.FC<{
  data: Array<{ name: string; value: number }>;
  currency: CurrencyCode;
}> = ({ data, currency }) => {
  const nonZero = data.filter((d) => d.value > 0);
  if (!nonZero.length) {
    return (
      <p className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
        Add expenses to visualize category breakdown.
      </p>
    );
  }

  return (
    <div className="h-64 w-full" role="img" aria-label="Category spending breakdown chart">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart accessibilityLayer={false}>
          <Pie
            data={nonZero}
            dataKey="value"
            nameKey="name"
            cx="50%"
            cy="50%"
            innerRadius={52}
            outerRadius={88}
            paddingAngle={3}
          >
            {nonZero.map((entry, idx) => (
              <Cell
                key={idx}
                fill={COLORS[idx % COLORS.length]}
                aria-label={`${entry.name}: ${formatMoney(entry.value, currency)}`}
              />
            ))}
          </Pie>
          <Tooltip formatter={(val: number) => formatMoney(val, currency)} />
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
};

export const MonthlyComparisonChart: React.FC<{
  data: Array<{ month: string; spent: number; budget: number }>;
  currency: CurrencyCode;
}> = ({ data, currency }) => {
  if (!data.length) {
    return (
      <p className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
        Monthly spending comparisons appear once expenses are recorded.
      </p>
    );
  }

  return (
    <div className="h-64 w-full" role="img" aria-label="Monthly spending vs budget chart">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart accessibilityLayer={false} data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.25} />
          <XAxis dataKey="month" tick={{ fontSize: 12 }} />
          <YAxis tick={{ fontSize: 12 }} />
          <Tooltip formatter={(val: number) => formatMoney(val, currency)} />
          <Bar dataKey="spent" name="Spent" fill="#16865c" radius={[6, 6, 0, 0]} />
          <Bar dataKey="budget" name="Budget" fill="#cbd5e1" radius={[6, 6, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
};
