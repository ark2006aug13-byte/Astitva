import { NextRequest, NextResponse } from 'next/server';
import { getAuthUserId, isAuthenticationError } from '@/lib/auth-user';
import { hasSupabaseServiceRole } from '@/lib/supabase-admin';
import { onboardingDb } from '@/lib/onboarding-db';
import { deleteParsedResumes } from '@/lib/resume-intelligence';
import { deleteLocalTailoredResumes } from '@/lib/local-resume-storage';

export const dynamic = 'force-dynamic';

export async function DELETE(req: NextRequest) {
  if (process.env.NODE_ENV === 'production' && !hasSupabaseServiceRole) {
    return NextResponse.json(
      { success: false, error: 'Resume storage is not configured.' },
      { status: 503 }
    );
  }

  try {
    const userId = await getAuthUserId(req);

    await deleteParsedResumes(userId);
    if (!hasSupabaseServiceRole) deleteLocalTailoredResumes(userId);

    await onboardingDb.upsertProfile(userId, {
      resume_url: null,
      resume_file_name: null,
      resume_skills: [],
      years_experience: 0,
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    if (isAuthenticationError(error)) {
      return NextResponse.json({ success: false, error: 'Authentication required.' }, { status: 401 });
    }
    console.error('[DELETE /api/resume] Error:', error);
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Resume removal failed.' },
      { status: 500 }
    );
  }
}
