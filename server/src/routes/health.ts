import { Router } from 'express';
import { isSupabaseAdminConfigured, isSupabaseServerConfigured } from '../env.js';
import { getAllProviderStatuses } from '../adapters/registry.js';

export const healthRouter = Router();

healthRouter.get('/', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'paisabachao-api',
    version: '2.0.0',
    timestamp: new Date().toISOString(),
    supabaseConfigured: isSupabaseServerConfigured(),
    supabaseAdminConfigured: isSupabaseAdminConfigured(),
    providers: getAllProviderStatuses().map((p) => ({
      store: p.store,
      mode: p.mode,
      configured: p.configured,
    })),
  });
});
