import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Baby,
  Copy,
  Crown,
  KeyRound,
  Lock,
  Plus,
  Shield,
  UserPlus,
  Users,
} from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { useAuth } from '@/context/AuthContext';
import { useData } from '@/context/DataContext';
import { fromPaise, toPaise } from '@/lib/finance';
import { currentMonthPrefix, formatIndianDate, formatMoney, formatMoneyClean } from '@/lib/format';
import type { FamilyRole } from '@/types/domain';

export const FamilyPage: React.FC = () => {
  const { user } = useAuth();
  const {
    data,
    addLocalFamilyMember,
    createFamilyGroup,
    updateFamilyBudget,
    createFamilyInvite,
    acceptFamilyInvite,
    updateFamilyMemberRole,
    removeFamilyMember,
    pushToast,
  } = useData();

  const currency = data.profile.currency;
  const tz = data.profile.timezone;
  const monthPrefix = currentMonthPrefix(tz);

  const [localMemberName, setLocalMemberName] = useState('');
  const [groupName, setGroupName] = useState('');
  const [sharedBudget, setSharedBudget] = useState('35000');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'admin' | 'member' | 'restricted'>('member');
  const [joinCode, setJoinCode] = useState('');
  const [editBudget, setEditBudget] = useState(
    String(data.familyGroup?.sharedMonthlyBudget ?? 35000),
  );

  // Isolated Supervised Child/Teen Allowance Sandbox (never exposes household financial records)
  const [kidsSandboxOpen, setKidsSandboxOpen] = useState(false);
  const [kidsAllowance, setKidsAllowance] = useState(500);
  const [kidsSpent, setKidsSpent] = useState(0);
  const [kidsItem, setKidsItem] = useState('');
  const [kidsItemCost, setKidsItemCost] = useState('');
  const [kidsLog, setKidsLog] = useState<Array<{ id: string; item: string; cost: number }>>([]);

  useEffect(() => {
    if (data.familyGroup) {
      setEditBudget(String(data.familyGroup.sharedMonthlyBudget));
    }
  }, [data.familyGroup]);

  const monthlyExpenses = useMemo(
    () =>
      data.expenses.filter(
        (e) =>
          e.date.startsWith(monthPrefix) &&
          ((e.transactionType ?? 'expense') === 'expense' || e.transactionType === 'refund'),
      ),
    [data.expenses, monthPrefix],
  );

  const sharedFamilyExpenses = monthlyExpenses.filter((e) => e.visibility === 'family');
  const privatePersonalExpenses = monthlyExpenses.filter((e) => e.visibility === 'private');

  const sharedTotal = fromPaise(
    Math.max(
      0,
      sharedFamilyExpenses.reduce(
        (s, e) => s + (e.transactionType === 'refund' ? -toPaise(e.amount) : toPaise(e.amount)),
        0,
      ),
    ),
  );
  const privateTotal = fromPaise(
    Math.max(
      0,
      privatePersonalExpenses.reduce(
        (s, e) => s + (e.transactionType === 'refund' ? -toPaise(e.amount) : toPaise(e.amount)),
        0,
      ),
    ),
  );

  const myMemberRecord = data.familyGroup?.members.find((m) => m.userId === user?.id);
  const myRole: FamilyRole =
    user && data.familyGroup && data.familyGroup.ownerId === user.id
      ? 'owner'
      : myMemberRecord?.role ?? 'member';
  const canManage = myRole === 'owner' || myRole === 'admin';
  const isRestricted = myRole === 'restricted';

  const contributorBreakdown = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of sharedFamilyExpenses) {
      const delta = e.transactionType === 'refund' ? -toPaise(e.amount) : toPaise(e.amount);
      map.set(e.memberLabel, (map.get(e.memberLabel) ?? 0) + delta);
    }
    return Array.from(map.entries())
      .map(([name, paise]) => ({ name, amount: fromPaise(Math.max(0, paise)) }))
      .filter((c) => c.amount > 0)
      .sort((a, b) => b.amount - a.amount);
  }, [sharedFamilyExpenses]);

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="pb-heading-screen">Family Wallet & Household Budget</h1>
            <p className="text-sm text-[var(--pb-text-secondary)]">
              Manage shared household spending, invites, roles (Owner / Admin / Member / Restricted), and private personal records enforced by database RLS.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setKidsSandboxOpen((v) => !v)}
            className="pb-btn-secondary shrink-0 text-xs"
          >
            <Baby className="h-4 w-4 text-[#087F5B]" />
            {kidsSandboxOpen ? 'Close Supervised Kids Demo' : 'Kids Pocket Money Demo'}
          </button>
        </div>

        {/* Supervised Isolated Allowance Sandbox for Children (zero household data exposed!) */}
        {kidsSandboxOpen ? (
          <div className="pb-card border-2 border-[#087F5B]/40 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-extrabold uppercase text-[#087F5B]">
                  Supervised Allowance Sandbox (Isolated)
                </div>
                <h2 className="pb-heading-section">Practice Pocket Money Budgeting</h2>
                <p className="text-xs text-[var(--pb-text-secondary)]">
                  Safe practice mode for children — zero household accounts, bills, or personal data are visible or collected here.
                </p>
              </div>
              <div className="text-right">
                <div className="text-xs text-[var(--pb-text-secondary)]">Remaining Pocket Money</div>
                <div className="text-2xl font-extrabold text-[#087F5B] tabular-nums">
                  {formatMoneyClean(Math.max(0, kidsAllowance - kidsSpent), currency)}
                </div>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-semibold">Weekly Allowance (₹)</label>
                <input
                  type="number"
                  min={0}
                  value={kidsAllowance}
                  onChange={(e) => setKidsAllowance(Math.max(0, Number(e.target.value) || 0))}
                  className="pb-input"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">What did you buy?</label>
                <input
                  type="text"
                  value={kidsItem}
                  onChange={(e) => setKidsItem(e.target.value)}
                  placeholder="e.g. Notebook, Ice cream"
                  className="pb-input"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">Cost (₹)</label>
                <div className="flex gap-2">
                  <input
                    type="number"
                    min={1}
                    value={kidsItemCost}
                    onChange={(e) => setKidsItemCost(e.target.value)}
                    placeholder="50"
                    className="pb-input"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const c = Number(kidsItemCost);
                      if (!kidsItem.trim() || !Number.isFinite(c) || c <= 0) return;
                      setKidsSpent((s) => s + c);
                      setKidsLog((prev) => [
                        { id: String(Date.now()), item: kidsItem.trim(), cost: c },
                        ...prev,
                      ]);
                      setKidsItem('');
                      setKidsItemCost('');
                    }}
                    className="pb-btn-primary px-4 text-xs"
                  >
                    Add
                  </button>
                </div>
              </div>
            </div>

            {kidsLog.length > 0 ? (
              <ul className="space-y-1.5 text-xs">
                {kidsLog.map((k) => (
                  <li
                    key={k.id}
                    className="flex justify-between rounded-xl bg-[var(--pb-surface-muted)] px-3 py-2 font-semibold"
                  >
                    <span>{k.item}</span>
                    <span>{formatMoneyClean(k.cost, currency)}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}

        {/* Cloud Family Wallet */}
        {!user ? (
          <div className="pb-card border-[#087F5B]/30 bg-[#E8F8F0]/50 p-5 space-y-3 dark:bg-emerald-950/30">
            <div className="flex items-center gap-2 text-base font-bold text-[#065F46] dark:text-emerald-100">
              <Shield className="h-5 w-5 text-[#087F5B]" />
              Multi-User Family Invites Require a Signed-In Account
            </div>
            <p className="text-sm text-[var(--pb-text-secondary)]">
              In Guest Mode, member labels stay on this device only. Sign in with Google or Email to create a multi-user Family Wallet with secure invitations and Row-Level Security.
            </p>
            <Link to="/register" className="pb-btn-primary inline-flex text-xs">
              Create Account for Family Sharing
            </Link>
          </div>
        ) : !data.familyGroup ? (
          <div className="grid gap-6 md:grid-cols-2">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!groupName.trim()) return;
                await createFamilyGroup(groupName.trim(), Math.max(0, Number(sharedBudget) || 25000));
                setGroupName('');
              }}
              className="pb-card p-6 space-y-4"
            >
              <h2 className="pb-heading-section flex items-center gap-2">
                <Users className="h-5 w-5 text-[#087F5B]" />
                Create a Family Group (You as Owner)
              </h2>
              <input
                type="text"
                required
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                placeholder="Family name (e.g. Sharma Household)"
                className="pb-input"
              />
              <input
                type="number"
                required
                min={0}
                step={500}
                value={sharedBudget}
                onChange={(e) => setSharedBudget(e.target.value)}
                placeholder="Shared monthly budget ₹"
                className="pb-input"
              />
              <button type="submit" className="pb-btn-primary">
                Create Family Group
              </button>
            </form>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!joinCode.trim()) return;
                try {
                  await acceptFamilyInvite(joinCode);
                  setJoinCode('');
                } catch (err) {
                  pushToast(err instanceof Error ? err.message : 'Invalid invite code', 'error');
                }
              }}
              className="pb-card p-6 space-y-4"
            >
              <h2 className="pb-heading-section flex items-center gap-2">
                <KeyRound className="h-5 w-5 text-[#087F5B]" />
                Join via Secure Invite Code
              </h2>
              <input
                type="text"
                required
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                placeholder="e.g. PB-A7K2M9"
                className="pb-input font-mono uppercase"
              />
              <button type="submit" className="pb-btn-secondary">
                Join Family Group
              </button>
            </form>
          </div>
        ) : (
          <div className="space-y-6">
            <div className="pb-card p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-bold uppercase text-[#087F5B]">
                    Active Family Wallet
                  </div>
                  <h2 className="text-xl font-extrabold">{data.familyGroup.name}</h2>
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-xl bg-[#E8F8F0] px-3 py-1.5 text-xs font-extrabold capitalize text-[#065F46] dark:bg-emerald-950 dark:text-emerald-200">
                  <Crown className="h-3.5 w-3.5" />
                  Your Role: {myRole}
                </span>
              </div>

              {isRestricted ? (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
                  Restricted Member view: you can log your own expenses and view shared family grocery lists, while full household administration is locked.
                </div>
              ) : null}

              <div className="grid gap-4 sm:grid-cols-3">
                <div className="rounded-2xl border border-[var(--pb-border)] p-4">
                  <div className="text-xs text-[var(--pb-text-secondary)]">Shared Household Budget</div>
                  <div className="mt-1 text-xl font-extrabold tabular-nums">
                    {formatMoney(data.familyGroup.sharedMonthlyBudget, currency)}
                  </div>
                  {canManage ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void updateFamilyBudget(Math.max(0, Number(editBudget) || 0));
                      }}
                      className="mt-2 flex gap-2"
                    >
                      <input
                        type="number"
                        min={0}
                        value={editBudget}
                        onChange={(e) => setEditBudget(e.target.value)}
                        className="pb-input min-h-[44px] w-28 px-2.5 py-1 text-xs"
                      />
                      <button type="submit" className="pb-btn-secondary min-h-[44px] px-3 text-xs">
                        Update
                      </button>
                    </form>
                  ) : null}
                </div>

                <div className="rounded-2xl border border-[var(--pb-border)] p-4">
                  <div className="text-xs text-[var(--pb-text-secondary)]">
                    Shared Family Expenses ({monthPrefix})
                  </div>
                  <div className="mt-1 text-xl font-extrabold tabular-nums text-[#087F5B]">
                    {formatMoney(sharedTotal, currency)}
                  </div>
                  <div className="mt-1 text-xs text-[var(--pb-text-secondary)]">
                    {sharedFamilyExpenses.length} shared transactions
                  </div>
                </div>

                <div className="rounded-2xl border border-[var(--pb-border)] p-4">
                  <div className="flex items-center gap-1 text-xs text-[var(--pb-text-secondary)]">
                    <Lock className="h-3.5 w-3.5" /> Private Personal Expenses
                  </div>
                  <div className="mt-1 text-xl font-extrabold tabular-nums">
                    {formatMoney(privateTotal, currency)}
                  </div>
                  <div className="mt-1 text-xs text-[var(--pb-text-secondary)]">
                    Strictly private to your account (RLS protected)
                  </div>
                </div>
              </div>

              {/* Contribution Summary + Shared Expenses List */}
              {contributorBreakdown.length > 0 ? (
                <div className="space-y-2">
                  <h3 className="text-sm font-bold">Family Contribution Summary ({monthPrefix})</h3>
                  <div className="grid gap-2 sm:grid-cols-3">
                    {contributorBreakdown.map((c) => (
                      <div
                        key={c.name}
                        className="flex items-center justify-between rounded-xl bg-[var(--pb-surface-muted)] px-3.5 py-2.5 text-sm"
                      >
                        <span className="font-semibold">{c.name}</span>
                        <span className="font-extrabold tabular-nums">
                          {formatMoneyClean(c.amount, currency)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              {sharedFamilyExpenses.length > 0 ? (
                <div className="space-y-2">
                  <h3 className="text-sm font-bold">Recent Shared Household Expenses</h3>
                  <ul className="divide-y divide-[var(--pb-border)] text-xs sm:text-sm">
                    {sharedFamilyExpenses.slice(0, 6).map((exp) => (
                      <li key={exp.id} className="flex items-center justify-between py-2.5">
                        <div>
                          <span className="font-bold">{exp.description}</span>
                          <span className="ml-2 text-xs text-[var(--pb-text-secondary)]">
                            {exp.memberLabel} • {formatIndianDate(exp.date, tz)}
                          </span>
                        </div>
                        <span className="font-extrabold tabular-nums">
                          {formatMoneyClean(exp.amount, currency)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {/* Members & Role Management */}
              <div>
                <h3 className="text-sm font-bold mb-2">
                  Members ({data.familyGroup.members.length})
                </h3>
                <div className="space-y-2">
                  {data.familyGroup.members.map((m) => (
                    <div
                      key={m.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--pb-border)] px-4 py-2.5 text-sm"
                    >
                      <div className="flex items-center gap-2">
                        <span className="font-bold">{m.displayName}</span>
                        <span className="rounded-md bg-[var(--pb-surface-muted)] px-2 py-0.5 text-[11px] font-bold uppercase">
                          {m.role}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        {myRole === 'owner' && m.role !== 'owner' ? (
                          <select
                            aria-label={`Role for ${m.displayName}`}
                            value={m.role}
                            onChange={(e) =>
                              void updateFamilyMemberRole(m.id, e.target.value as FamilyRole)
                            }
                            className="pb-input min-h-[40px] w-36 py-1 text-xs"
                          >
                            <option value="admin">Admin</option>
                            <option value="member">Member</option>
                            <option value="restricted">Restricted</option>
                          </select>
                        ) : null}
                        {(canManage && m.role !== 'owner') || (!canManage && m.userId === user.id) ? (
                          <button
                            type="button"
                            onClick={() => void removeFamilyMember(m.id)}
                            className="min-h-[40px] px-2 text-xs font-bold text-[#C2413B] hover:underline"
                          >
                            {m.userId === user.id ? 'Leave Group' : 'Remove'}
                          </button>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Invites */}
              {canManage ? (
                <div className="border-t border-[var(--pb-border)] pt-4 space-y-3">
                  <h3 className="text-sm font-bold">Invite Family Member</h3>
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      try {
                        const code = await createFamilyInvite(inviteEmail || undefined, inviteRole);
                        setInviteEmail('');
                        pushToast(`Created invite code: ${code}`, 'success');
                      } catch (err) {
                        pushToast(err instanceof Error ? err.message : 'Invite failed', 'error');
                      }
                    }}
                    className="flex flex-wrap gap-2"
                  >
                    <input
                      type="email"
                      value={inviteEmail}
                      onChange={(e) => setInviteEmail(e.target.value)}
                      placeholder="Member email (optional lock)"
                      className="pb-input flex-1 min-w-[200px]"
                    />
                    <select
                      value={inviteRole}
                      onChange={(e) =>
                        setInviteRole(e.target.value as 'admin' | 'member' | 'restricted')
                      }
                      className="pb-input sm:w-40"
                    >
                      <option value="member">Member</option>
                      <option value="admin">Admin</option>
                      <option value="restricted">Restricted</option>
                    </select>
                    <button type="submit" className="pb-btn-primary text-xs">
                      <UserPlus className="h-4 w-4" /> Generate Invite Code
                    </button>
                  </form>

                  {data.familyGroup.invites.length > 0 ? (
                    <div className="space-y-2 text-xs">
                      {data.familyGroup.invites.map((inv) => (
                        <div
                          key={inv.id}
                          className="flex items-center justify-between rounded-xl bg-[var(--pb-surface-muted)] px-3 py-2"
                        >
                          <div>
                            <span className="font-mono font-bold">{inv.inviteCode}</span>
                            <span className="ml-2 text-[var(--pb-text-secondary)]">
                              ({inv.role}) • {inv.invitedEmail || 'Any authenticated user'} • {inv.status}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard?.writeText(inv.inviteCode);
                              pushToast('Invite code copied.', 'info');
                            }}
                            className="inline-flex min-h-[38px] items-center gap-1 font-bold text-[#087F5B]"
                          >
                            <Copy className="h-3.5 w-3.5" /> Copy
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>
        )}

        {/* Local Member Labels & Monthly Breakdown */}
        <div className="pb-card p-6 space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="pb-heading-section">Household Member Spending ({monthPrefix})</h2>
              <p className="text-xs text-[var(--pb-text-secondary)]">
                Add member labels (e.g. Maa, Papa, Spouse) to track spending by member.
              </p>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!localMemberName.trim()) return;
                addLocalFamilyMember(localMemberName.trim());
                setLocalMemberName('');
                pushToast('Family member label added.', 'success');
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={localMemberName}
                onChange={(e) => setLocalMemberName(e.target.value)}
                placeholder="Member name"
                className="pb-input max-w-[180px]"
              />
              <button type="submit" className="pb-btn-secondary">
                <Plus className="h-4 w-4" /> Add Label
              </button>
            </form>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {data.localFamilyLabels.map((member) => {
              const total = fromPaise(
                monthlyExpenses
                  .filter((e) => e.memberLabel === member)
                  .reduce((s, e) => s + toPaise(e.amount), 0),
              );
              return (
                <div key={member} className="rounded-2xl border border-[var(--pb-border)] p-4">
                  <div className="text-sm font-bold">{member}</div>
                  <div className="mt-1 text-xl font-extrabold text-[#087F5B] tabular-nums">
                    {formatMoney(total, currency)}
                  </div>
                  <div className="mt-0.5 text-xs text-[var(--pb-text-secondary)]">This month</div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </AppShell>
  );
};
