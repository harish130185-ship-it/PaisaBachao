-- PaisaBachao V4.4 - Additive Voice Entry "Save on Voice Command" Preference
-- Run in Supabase SQL Editor AFTER 0001-0009.
-- SAFETY GUARANTEES:
--   * Strictly additive and idempotent: never drops tables, never deletes or overwrites user data.
--   * Default is true (ON): explicit spoken save commands save valid, confident entries directly.
--   * Does NOT run SQL on production automatically.

alter table public.profiles
  add column if not exists voice_save_on_command boolean not null default true;
