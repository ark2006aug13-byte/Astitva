import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import {
  createDemoSessionToken,
  demoSessionCookieName,
  demoSessionTtlSeconds,
} from '@/lib/auth-user';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const email = typeof body.email === 'string' ? body.email.trim().slice(0, 254) : '';
    const name = typeof body.name === 'string' ? body.name.trim().slice(0, 100) : '';

    // Each visitor receives a separate identity with an empty profile. No shared
    // demo account or sample resume data is exposed to the browser.
    const demoUserId = `demo-${randomUUID()}`;
    const token = createDemoSessionToken(demoUserId);
    const response = NextResponse.json({
      success: true,
      redirect: '/dashboard',
      user: { id: demoUserId, email, name },
    });

    response.cookies.set(demoSessionCookieName, token, {
      path: '/',
      maxAge: demoSessionTtlSeconds,
      sameSite: 'lax',
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
    });
    response.cookies.delete('cp_user_id');

    return response;
  } catch (error: unknown) {
    console.error('[POST /api/auth/demo-login] Error:', error);
    return NextResponse.json(
      { success: false, error: 'Could not start the workspace session.' },
      { status: 503 }
    );
  }
}

export async function DELETE() {
  const response = NextResponse.json({ success: true });
  response.cookies.set(demoSessionCookieName, '', {
    path: '/',
    maxAge: 0,
    sameSite: 'lax',
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
  });
  response.cookies.delete('cp_user_id');
  return response;
}
