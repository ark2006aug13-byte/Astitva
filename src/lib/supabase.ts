import { createClient } from '@supabase/supabase-js';

const configuredUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
const configuredPublicKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_KEY;

// Never fall back to a real project. The local judge/demo path uses in-memory
// stores unless the operator explicitly configures a Supabase project.
export const SUPABASE_URL = configuredUrl || 'https://supabase-not-configured.invalid';
export const SUPABASE_KEY = configuredPublicKey || 'local-demo-not-configured';
export const hasSupabasePublicConfig = Boolean(configuredUrl && configuredPublicKey);

export const disabledSupabaseFetch: typeof fetch = async () => new Response(
  JSON.stringify({ error: 'Supabase is not configured for this local prototype.' }),
  // Use a non-retryable status: 503 makes PostgREST retry with backoff even
  // though this local fetch deliberately never contacts a network.
  { status: 400, headers: { 'Content-Type': 'application/json' } }
);

const supabaseFetch = hasSupabasePublicConfig ? fetch : disabledSupabaseFetch;

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  global: { fetch: supabaseFetch },
});
