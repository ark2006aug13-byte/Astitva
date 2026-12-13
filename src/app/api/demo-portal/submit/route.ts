import { NextResponse } from 'next/server';

/**
 * Employer submission is intentionally unavailable until a verified employer integration exists.
 */
export async function POST() {
  return NextResponse.json(
    {
      ok: false,
      error: 'Employer application submission is not configured. No application was sent.',
    },
    { status: 501 }
  );
}
