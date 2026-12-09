import { Router } from 'express';
import { getSupabaseKeyFormat, isSupabaseAdminConfigured, isSupabaseServerConfigured, env } from '../env.js';
import { getAllProviderStatuses } from '../adapters/registry.js';
import { verifySupabaseConnection } from '../lib/supabaseHealth.js';

export const healthRouter = Router();

healthRouter.get('/', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'paisabachao-api',
    version: '2.0.0',
    timestamp: new Date().toISOString(),
    supabaseConfigured: isSupabaseServerConfigured(),
    supabaseKeyFormat: getSupabaseKeyFormat(env.supabasePublishableKey),
    supabaseAdminConfigured: isSupabaseAdminConfigured(),
    providers: getAllProviderStatuses().map((p) => ({
      store: p.store,
      mode: p.mode,
      configured: p.configured,
    })),
  });
});

healthRouter.get('/supabase', async (_req, res) => {
  const report = await verifySupabaseConnection();
  const statusCode = report.configured && report.authReachable && report.restReachable ? 200 : 503;
  res.status(statusCode).json(report);
});
