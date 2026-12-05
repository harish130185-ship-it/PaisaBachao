import { Router } from 'express';
import { z } from 'zod';
import { getAllProviderStatuses, searchAuthorizedProviders } from '../adapters/registry.js';

export const providersRouter = Router();

const searchSchema = z.object({
  query: z.string().trim().min(1).max(120),
  pinCode: z
    .string()
    .trim()
    .regex(/^[0-9]{6}$/)
    .optional()
    .or(z.literal('')),
});

providersRouter.get('/status', (_req, res) => {
  res.json({
    checkedAt: new Date().toISOString(),
    providers: getAllProviderStatuses(),
  });
});

providersRouter.post('/search', async (req, res) => {
  const parsed = searchSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid search query or 6-digit Indian PIN code', details: parsed.error.flatten() });
    return;
  }

  const { query, pinCode } = parsed.data;
  const result = await searchAuthorizedProviders(query, pinCode || undefined);
  res.json({
    query,
    pinCode: pinCode || null,
    checkedAt: new Date().toISOString(),
    ...result,
  });
});
