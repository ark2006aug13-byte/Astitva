import 'server-only';

import { createClient } from '@supabase/supabase-js';
import { disabledSupabaseFetch, hasSupabasePublicConfig, SUPABASE_KEY, SUPABASE_URL } from '@/lib/supabase';

/**
 * Server-side Supabase client. Never import this module from browser code. It
 * makes remote requests only when a URL and key are explicitly configured;
 * otherwise a non-retryable local fetch error keeps database helpers on their in-memory fallback.
 */
const serviceRoleKey = (
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY
)?.trim();

const configuredUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
const hasServerSupabaseConfig = Boolean(configuredUrl && (serviceRoleKey || hasSupabasePublicConfig));

export const supabaseAdmin = createClient(SUPABASE_URL, serviceRoleKey || SUPABASE_KEY, {
  global: { fetch: hasServerSupabaseConfig ? fetch : disabledSupabaseFetch },
  auth: {
    autoRefreshToken: false,
    persistSession: false,
    detectSessionInUrl: false,
  },
});

export const hasSupabaseServiceRole = Boolean(serviceRoleKey && configuredUrl);
