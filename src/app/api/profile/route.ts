import { NextRequest, NextResponse } from 'next/server';
import { getAuthUserEmail, getAuthUserId, isAuthenticationError } from '@/lib/auth-user';
import { hasSupabaseServiceRole } from '@/lib/supabase-admin';
import { onboardingDb } from '@/lib/onboarding-db';

export const dynamic = 'force-dynamic';

function configurationError() {
  return NextResponse.json(
    { success: false, error: 'Profile storage is not configured. Add the server-side Supabase service-role key.' },
    { status: 503 }
  );
}

function authenticationError() {
  return NextResponse.json({ success: false, error: 'Authentication required.' }, { status: 401 });
}

function isValidEmail(value: unknown): value is string {
  return typeof value === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

export async function GET(req: NextRequest) {
  if (process.env.NODE_ENV === 'production' && !hasSupabaseServiceRole) return configurationError();

  try {
    const userId = await getAuthUserId(req);

    // First visit gets neutral defaults only; never seed sample candidate details.
    let profile = await onboardingDb.getProfile(userId);
    if (!profile) {
      profile = await onboardingDb.upsertProfile(userId, {
        currency: 'INR',
        onboarding_complete: false,
        resume_url: null,
        resume_file_name: null,
        resume_skills: [],
      });
    }

    let preferences = await onboardingDb.getPreferences(userId);
    if (!preferences) {
      preferences = await onboardingDb.upsertPreferences(userId, {
        mode: 'copilot',
        auto_apply_threshold: 80,
        daily_cap: 5,
        notify_email: true,
        notify_whatsapp: false,
        notify_telegram: false,
      });
    }

    let screeningAnswers = await onboardingDb.getScreeningAnswers(userId);
    if (!screeningAnswers) {
      screeningAnswers = await onboardingDb.upsertScreeningAnswers(userId, {
        ai_drafted: false,
      });
    }

    const authEmail = await getAuthUserEmail(req);
    return NextResponse.json({ success: true, userId, authEmail, profile, preferences, screeningAnswers });
  } catch (error: unknown) {
    if (isAuthenticationError(error)) return authenticationError();
    console.error('[GET /api/profile] Error:', error);
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Internal Server Error' },
      { status: 500 }
    );
  }
}

export async function PATCH(req: NextRequest) {
  if (process.env.NODE_ENV === 'production' && !hasSupabaseServiceRole) return configurationError();

  try {
    const userId = await getAuthUserId(req);
    const body = await req.json().catch(() => ({}));
    const { profile, preferences, screeningAnswers } = body;

    let updatedProfile = null;
    let updatedPreferences = null;
    let updatedScreening = null;

    if (profile && typeof profile === 'object' && !Array.isArray(profile)) {
      if (profile.email && (!isValidEmail(profile.email) || profile.email.trim().length > 254)) {
        return NextResponse.json({ success: false, error: 'Provide a valid email address.' }, { status: 400 });
      }
      // Uploaded files are discarded. Parser-derived fields are server-owned;
      // accepting skills or experience counts from the browser would let a
      // client replace extracted facts with fabricated profile data.
      const safeProfile = { ...profile, resume_url: null };
      if (typeof safeProfile.email === 'string') safeProfile.email = safeProfile.email.trim().slice(0, 254);
      delete safeProfile.user_id;
      delete safeProfile.resume_skills;
      delete safeProfile.resume_file_name;
      delete safeProfile.years_experience;
      updatedProfile = await onboardingDb.upsertProfile(userId, safeProfile);
    }
    if (preferences && typeof preferences === 'object' && !Array.isArray(preferences)) {
      updatedPreferences = await onboardingDb.upsertPreferences(userId, preferences);
    }
    if (screeningAnswers && typeof screeningAnswers === 'object' && !Array.isArray(screeningAnswers)) {
      updatedScreening = await onboardingDb.upsertScreeningAnswers(userId, screeningAnswers);
    }

    return NextResponse.json({
      success: true,
      userId,
      profile: updatedProfile || (await onboardingDb.getProfile(userId)),
      preferences: updatedPreferences || (await onboardingDb.getPreferences(userId)),
      screeningAnswers: updatedScreening || (await onboardingDb.getScreeningAnswers(userId)),
    });
  } catch (error: unknown) {
    if (isAuthenticationError(error)) return authenticationError();
    console.error('[PATCH /api/profile] Error:', error);
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Internal Server Error' },
      { status: 500 }
    );
  }
}
