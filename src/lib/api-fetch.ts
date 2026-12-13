'use client';

import { supabase } from '@/lib/supabase';

/** Same-origin API helper that forwards a verified Supabase access token when present. */
export async function apiFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);

  if (!headers.has('Authorization')) {
    try {
      const { data } = await supabase.auth.getSession();
      const accessToken = data.session?.access_token;
      if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
    } catch {
      // Signed demo sessions use the HTTP-only cookie instead.
    }
  }

  return fetch(input, {
    ...init,
    headers,
    credentials: init.credentials || 'same-origin',
  });
}
