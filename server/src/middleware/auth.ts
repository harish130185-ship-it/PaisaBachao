import type { NextFunction, Request, Response } from 'express';
import { createClient, type User } from '@supabase/supabase-js';
import { env, isSupabaseServerConfigured } from '../env.js';

export interface AuthenticatedRequest extends Request {
  authUser?: User;
  accessToken?: string;
}

export async function requireSupabaseAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  if (!isSupabaseServerConfigured()) {
    res.status(503).json({
      error: 'Supabase authentication is not configured on this server.',
    });
    return;
  }

  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Missing Bearer token' });
    return;
  }

  const token = header.slice('Bearer '.length).trim();
  const client = createClient(env.supabaseUrl, env.supabasePublishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data, error } = await client.auth.getUser(token);
  if (error || !data.user) {
    res.status(401).json({ error: 'Invalid or expired session token' });
    return;
  }

  req.authUser = data.user;
  req.accessToken = token;
  next();
}
