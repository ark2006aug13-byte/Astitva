import { NextResponse } from 'next/server';

/** Employer verification flows are unavailable until a real portal integration exists. */
export async function POST() {
  return NextResponse.json(
    {
      ok: false,
      error: 'Employer verification is not configured. No application was submitted.',
    },
    { status: 501 }
  );
}
