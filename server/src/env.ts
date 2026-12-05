import dotenv from 'dotenv';

dotenv.config();

export const env = {
  port: Number(process.env.PORT || 4000),
  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:5173',
  supabaseUrl: process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '',
  supabaseAnonKey: process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '',
  supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY || '',
  amazonCreatorsId: process.env.AMAZON_CREATORS_CREDENTIAL_ID || '',
  amazonCreatorsSecret: process.env.AMAZON_CREATORS_CREDENTIAL_SECRET || '',
  amazonAssociateTag: process.env.AMAZON_ASSOCIATE_TAG || '',
  cuelinksApiKey: process.env.CUELINKS_API_KEY || '',
};

export const isSupabaseServerConfigured = (): boolean =>
  Boolean(env.supabaseUrl && env.supabaseAnonKey);

export const isSupabaseAdminConfigured = (): boolean =>
  Boolean(env.supabaseUrl && env.supabaseServiceRoleKey);
