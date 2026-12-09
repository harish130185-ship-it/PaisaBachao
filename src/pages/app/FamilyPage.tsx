import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Copy, Crown, KeyRound, Lock, Plus, Shield, UserPlus, Users } from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { useAuth } from '@/context/AuthContext';
import { useData } from '@/context/DataContext';
import { currentMonthPrefix, formatMoney } from '@/lib/format';

export const FamilyPage: React.FC = () => {
  const { user } = useAuth();
  const {
    data,
    addLocalFamilyMember,
    createFamilyGroup,
    updateFamilyBudget,
    createFamilyInvite,
    acceptFamilyInvite,
    removeFamilyMember,
    pushToast,
  } = useData();

  const currency = data.profile.currency;
  const monthPrefix = currentMonthPrefix();

  const [localMemberName, setLocalMemberName] = useState('');
  const [groupName, setGroupName] = useState('');
  const [sharedBudget, setSharedBudget] = useState('35000');
  const [inviteEmail, setInviteEmail] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [editBudget, setEditBudget] = useState(
    String(data.familyGroup?.sharedMonthlyBudget ?? 35000),
  );

  const monthlyExpenses = useMemo(
    () => data.expenses.filter((e) => e.date.startsWith(monthPrefix)),
    [data.expenses, monthPrefix],
  );

  const sharedFamilyExpenses = monthlyExpenses.filter((e) => e.visibility === 'family');
  const privatePersonalExpenses = monthlyExpenses.filter((e) => e.visibility === 'private');

  const isOwner = Boolean(
    user && data.familyGroup && data.familyGroup.ownerId === user.id,
  );

  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold">Family Budget Management</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Collaborate with family members on household budgets and shared grocery lists while keeping personal expenses strictly private.
          </p>
        </div>

        {/* Cloud Multi-User Family Group Section */}
        {!user ? (
          <div className="pb-card border-brand-200 bg-brand-50/50 p-5 space-y-3 dark:border-brand-900 dark:bg-brand-950/30">
            <div className="flex items-center gap-2 text-base font-bold text-brand-900 dark:text-brand-100">
              <Shield className="h-5 w-5 text-brand-600" />
              Multi-User Family Invites Require a Signed-In Account
            </div>
            <p className="text-sm text-brand-800 dark:text-brand-300">
              In Guest Mode, family member labels stay on this device only. Sign in with Supabase to create a real multi-user family group with invite codes, Owner/Member roles, and Row-Level Security.
            </p>
            <Link to="/register" className="pb-btn-primary inline-flex text-xs">
              Create Account to Enable Multi-User Family Sharing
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
              <h2 className="flex items-center gap-2 text-lg font-bold">
                <Users className="h-5 w-5 text-brand-600" />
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
              <h2 className="flex items-center gap-2 text-lg font-bold">
                <KeyRound className="h-5 w-5 text-brand-600" />
                Join via Invite Code
              </h2>
              <p className="text-xs text-slate-500">
                Enter the secure invite code shared by your family group owner.
              </p>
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
            <div className="pb-card p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-bold uppercase text-brand-700 dark:text-brand-300">
                    Active Family Group
                  </div>
                  <h2 className="text-xl font-bold">{data.familyGroup.name}</h2>
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-xl bg-brand-100 px-3 py-1 text-xs font-bold text-brand-800 dark:bg-brand-900/50 dark:text-brand-200">
                  <Crown className="h-3.5 w-3.5" />
                  Your Role: {isOwner ? 'Owner' : 'Member'}
                </span>
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                  <div className="text-xs text-slate-500">Shared Household Budget</div>
                  <div className="mt-1 text-xl font-extrabold">
                    {formatMoney(data.familyGroup.sharedMonthlyBudget, currency)}
                  </div>
                  {isOwner ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        updateFamilyBudget(Math.max(0, Number(editBudget) || 0));
                      }}
                      className="mt-2 flex gap-2"
                    >
                      <input
                        type="number"
                        min={0}
                        value={editBudget}
                        onChange={(e) => setEditBudget(e.target.value)}
                        className="min-h-[44px] w-28 rounded-xl border border-slate-300 px-2.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-950"
                      />
                      <button type="submit" className="pb-btn-secondary min-h-[44px] px-3 py-1 text-xs">
                        Update
                      </button>
                    </form>
                  ) : null}
                </div>

                <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                  <div className="text-xs text-slate-500">Shared Family Expenses (This Month)</div>
                  <div className="mt-1 text-xl font-extrabold">
                    {formatMoney(
                      sharedFamilyExpenses.reduce((s, e) => s + e.amount, 0),
                      currency,
                    )}
                  </div>
                  <div className="mt-1 text-xs text-slate-500">
                    {sharedFamilyExpenses.length} shared transactions visible to group
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                  <div className="flex items-center gap-1 text-xs text-slate-500">
                    <Lock className="h-3.5 w-3.5" /> Private Personal Expenses
                  </div>
                  <div className="mt-1 text-xl font-extrabold">
                    {formatMoney(
                      privatePersonalExpenses.reduce((s, e) => s + e.amount, 0),
                      currency,
                    )}
                  </div>
                  <div className="mt-1 text-xs text-slate-500">
                    Never shared with other family accounts
                  </div>
                </div>
              </div>

              {/* Members Table */}
              <div>
                <h3 className="text-sm font-bold mb-2">
                  Members ({data.familyGroup.members.length})
                </h3>
                <div className="space-y-2">
                  {data.familyGroup.members.map((m) => (
                    <div
                      key={m.id}
                      className="flex items-center justify-between rounded-xl border border-slate-200 px-4 py-2.5 text-sm dark:border-slate-800"
                    >
                      <div>
                        <span className="font-semibold">{m.displayName}</span>
                        <span className="ml-2 rounded-md bg-slate-100 px-2 py-0.5 text-[11px] uppercase text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                          {m.role}
                        </span>
                      </div>
                      {(isOwner && m.role !== 'owner') || (!isOwner && m.userId === user.id) ? (
                        <button
                          type="button"
                          onClick={() => removeFamilyMember(m.id)}
                          className="text-xs font-semibold text-red-600 hover:underline"
                        >
                          {m.userId === user.id ? 'Leave Group' : 'Remove'}
                        </button>
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>

              {/* Owner Invites */}
              {isOwner ? (
                <div className="border-t border-slate-100 pt-4 dark:border-slate-800 space-y-3">
                  <h3 className="text-sm font-bold">Invite Family Member</h3>
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      try {
                        const code = await createFamilyInvite(inviteEmail || undefined);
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
                    <button type="submit" className="pb-btn-primary text-xs">
                      <UserPlus className="h-4 w-4" /> Generate Invite Code
                    </button>
                  </form>

                  {data.familyGroup.invites.length > 0 ? (
                    <div className="space-y-2 text-xs">
                      {data.familyGroup.invites.map((inv) => (
                        <div
                          key={inv.id}
                          className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 dark:bg-slate-950"
                        >
                          <div>
                            <span className="font-mono font-bold">{inv.inviteCode}</span>
                            <span className="ml-2 text-slate-500">
                              {inv.invitedEmail || 'Any authenticated user'} • {inv.status}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard?.writeText(inv.inviteCode);
                              pushToast('Invite code copied.', 'info');
                            }}
                            className="inline-flex items-center gap-1 font-semibold text-brand-700"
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

        {/* Local Member Labels & Per-Member Breakdown (works in both Guest and Cloud modes) */}
        <div className="pb-card p-6 space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-lg font-bold">Household Member Spending Breakdown ({monthPrefix})</h2>
              <p className="text-xs text-slate-500">
                Add member labels (e.g. Maa, Papa, Spouse) to tag expenses per person.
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
              const total = monthlyExpenses
                .filter((e) => e.memberLabel === member)
                .reduce((s, e) => s + e.amount, 0);
              return (
                <div key={member} className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                  <div className="text-sm font-semibold">{member}</div>
                  <div className="mt-1 text-xl font-bold text-brand-700 dark:text-brand-300">
                    {formatMoney(total, currency)}
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500">This month</div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </AppShell>
  );
};
