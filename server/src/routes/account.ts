import { Router } from 'express';
import { createClient } from '@supabase/supabase-js';
import { env, isSupabaseAdminConfigured } from '../env.js';
import { requireSupabaseAuth, type AuthenticatedRequest } from '../middleware/auth.js';

export const accountRouter = Router();

accountRouter.post('/export', requireSupabaseAuth, async (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const token = req.accessToken!;

  const userClient = createClient(env.supabaseUrl, env.supabasePublishableKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const [
    profile,
    categories,
    incomes,
    expenses,
    goals,
    lists,
    items,
    quotes,
    fees,
    wishlist,
    plans,
    offers,
    billReminders,
    savedComparisons,
    financeAccounts,
    udharEntries,
    recurringRules,
    backupConnections,
    backupLogs,
  ] = await Promise.all([
    userClient.from('profiles').select('*').eq('id', user.id).maybeSingle(),
    userClient.from('expense_categories').select('*').eq('user_id', user.id),
    userClient.from('incomes').select('*').eq('user_id', user.id),
    userClient.from('expenses').select('*').eq('user_id', user.id),
    userClient.from('savings_goals').select('*').eq('user_id', user.id),
    userClient.from('shopping_lists').select('*').eq('user_id', user.id),
    userClient.from('shopping_items').select('*').eq('user_id', user.id),
    userClient.from('price_quotes').select('*').eq('user_id', user.id),
    userClient.from('store_configs').select('*').eq('user_id', user.id),
    userClient.from('wishlist_items').select('*').eq('user_id', user.id),
    userClient.from('recharge_plans').select('*').eq('user_id', user.id),
    userClient.from('offers').select('*').eq('user_id', user.id),
    userClient.from('bill_reminders').select('*').eq('user_id', user.id),
    userClient.from('saved_basket_comparisons').select('*').eq('user_id', user.id),
    userClient.from('finance_accounts').select('*').eq('user_id', user.id),
    userClient.from('udhar_entries').select('*').eq('user_id', user.id),
    userClient.from('recurring_rules').select('*').eq('user_id', user.id),
    userClient.from('backup_connections').select('*').eq('user_id', user.id),
    userClient.from('backup_logs').select('*').eq('user_id', user.id),
  ]);

  res.json({
    exportedAt: new Date().toISOString(),
    app: 'PaisaBachao V4',
    userId: user.id,
    profile: profile.data,
    categories: categories.data ?? [],
    incomes: incomes.data ?? [],
    expenses: expenses.data ?? [],
    goals: goals.data ?? [],
    shoppingLists: lists.data ?? [],
    shoppingItems: items.data ?? [],
    priceQuotes: quotes.data ?? [],
    storeConfigs: fees.data ?? [],
    wishlist: wishlist.data ?? [],
    rechargePlans: plans.data ?? [],
    offers: offers.data ?? [],
    billReminders: billReminders.error ? [] : (billReminders.data ?? []),
    savedComparisons: savedComparisons.error ? [] : (savedComparisons.data ?? []),
    financeAccounts: financeAccounts.error ? [] : (financeAccounts.data ?? []),
    udharEntries: udharEntries.error ? [] : (udharEntries.data ?? []),
    recurringRules: recurringRules.error ? [] : (recurringRules.data ?? []),
    backupConnections: backupConnections.error ? [] : (backupConnections.data ?? []),
    backupLogs: backupLogs.error ? [] : (backupLogs.data ?? []),
  });
});

accountRouter.delete('/', requireSupabaseAuth, async (req: AuthenticatedRequest, res) => {
  if (!isSupabaseAdminConfigured()) {
    res.status(503).json({
      error:
        'Server SUPABASE_SECRET_KEY is not configured. Deploy supabase/functions/delete-account or set SUPABASE_SECRET_KEY on the backend.',
    });
    return;
  }

  const user = req.authUser!;
  const adminClient = createClient(env.supabaseUrl, env.supabaseSecretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: files } = await adminClient.storage.from('bill-uploads').list(user.id);
  if (files && files.length > 0) {
    await adminClient.storage
      .from('bill-uploads')
      .remove(files.map((file) => `${user.id}/${file.name}`));
  }

  const { error } = await adminClient.auth.admin.deleteUser(user.id);
  if (error) {
    res.status(500).json({ error: error.message });
    return;
  }

  res.json({ deleted: true, userId: user.id });
});
