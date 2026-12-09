import { Router } from 'express';
import { createClient } from '@supabase/supabase-js';
import { env, isSupabaseServerConfigured } from '../env.js';
import { CURATED_REFERENCE_PLANS, OPERATOR_DIRECTORY } from '../adapters/rechargeCatalog.js';

export const rechargeRouter = Router();

rechargeRouter.get('/operators', async (_req, res) => {
  let dbPlans: unknown[] = [];

  if (isSupabaseServerConfigured()) {
    try {
      const client = createClient(env.supabaseUrl, env.supabasePublishableKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { data } = await client
        .from('recharge_plans')
        .select('*')
        .eq('is_public', true)
        .order('price', { ascending: true });
      if (data) dbPlans = data;
    } catch {
      // Fall back cleanly to static directory
    }
  }

  res.json({
    operators: OPERATOR_DIRECTORY,
    referencePlans: CURATED_REFERENCE_PLANS,
    publicDatabasePlans: dbPlans,
    disclaimer:
      'Live operator tariff APIs are not publicly open. Reference plans are manually maintained snapshots; verify latest circle rates on official operator sites before payment.',
  });
});
