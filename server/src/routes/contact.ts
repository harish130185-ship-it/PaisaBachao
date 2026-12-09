import { Router } from 'express';
import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { env, isSupabaseServerConfigured } from '../env.js';

export const contactRouter = Router();

const contactSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(150),
  subject: z.string().trim().min(3).max(160),
  message: z.string().trim().min(10).max(2500),
});

contactRouter.post('/', async (req, res) => {
  const parsed = contactSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please check your contact form fields', details: parsed.error.flatten() });
    return;
  }

  const { name, email, subject, message } = parsed.data;

  if (isSupabaseServerConfigured()) {
    try {
      const client = createClient(env.supabaseUrl, env.supabasePublishableKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { error } = await client.from('contact_messages').insert({
        name,
        email,
        subject,
        message,
      });
      if (error) {
        res.status(500).json({ error: 'Could not store contact inquiry in database.' });
        return;
      }
      res.status(201).json({
        received: true,
        storedInDatabase: true,
        message: 'Thank you! Your message has been recorded.',
      });
      return;
    } catch {
      res.status(500).json({ error: 'Database error while recording contact message.' });
      return;
    }
  }

  res.status(202).json({
    received: true,
    storedInDatabase: false,
    message:
      'Message validated. Configure Supabase environment variables to persist public contact messages to PostgreSQL.',
  });
});
