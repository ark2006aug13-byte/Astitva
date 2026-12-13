import { NextRequest, NextResponse } from 'next/server';
import { getAuthUserId, isAuthenticationError } from '@/lib/auth-user';
import { hasSupabaseServiceRole } from '@/lib/supabase-admin';
import { onboardingDb } from '@/lib/onboarding-db';
import {
  extractRawTextFromBuffer,
  parseResumeWithLLM,
  persistParsedResume,
} from '@/lib/resume-intelligence';
import { MAX_FILE_SIZE_BYTES } from '@/lib/security/file-validator';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function authError() {
  return NextResponse.json({ success: false, error: 'Sign in before saving profile data.' }, { status: 401 });
}

function configError() {
  return NextResponse.json(
    { success: false, error: 'Profile storage is not configured.' },
    { status: 503 }
  );
}

export async function POST(req: NextRequest) {
  if (process.env.NODE_ENV === 'production' && !hasSupabaseServiceRole) return configError();

  try {
    const userId = await getAuthUserId(req);
    const formData = await req.formData();
    const fullName = String(formData.get('fullName') || '').trim().slice(0, 120);
    const phone = String(formData.get('phone') || '').trim().slice(0, 40);
    const targetRole = String(formData.get('targetRole') || '').trim().slice(0, 120);
    const file = formData.get('resume');

    let parsedResume: Awaited<ReturnType<typeof parseResumeWithLLM>>['parsed'] | null = null;
    let fileName: string | null = null;

    if (file && typeof file !== 'string' && typeof file.arrayBuffer === 'function' && file.size > 0) {
      if (file.size > MAX_FILE_SIZE_BYTES) {
        return NextResponse.json({ success: false, error: 'Resume must be 5 MB or smaller.' }, { status: 413 });
      }
      fileName = file.name.slice(0, 180);
      const rawText = await extractRawTextFromBuffer(Buffer.from(await file.arrayBuffer()), file.name, file.type);
      parsedResume = (await parseResumeWithLLM(rawText)).parsed;
      await persistParsedResume(userId, parsedResume, fileName);
    }

    const existing = await onboardingDb.getProfile(userId);
    const profile = await onboardingDb.upsertProfile(userId, {
      ...(fullName ? { full_name: fullName } : {}),
      ...(phone ? { phone } : {}),
      ...(targetRole ? { target_roles: [targetRole] } : {}),
      resume_url: null,
    });

    return NextResponse.json({
      success: true,
      message: 'Profile data saved. Resume files are processed in memory and are not retained.',
      supabaseSaved: hasSupabaseServiceRole,
      record: {
        id: userId,
        full_name: profile.full_name || existing?.full_name || fullName,
        email: '',
        phone: profile.phone || existing?.phone || phone,
        target_role: profile.target_roles?.[0] || existing?.target_roles?.[0] || targetRole,
        skills: (parsedResume?.skills || profile.resume_skills || []).join(', '),
        resume_file_name: fileName || profile.resume_file_name || null,
        resume_url: null,
        created_at: profile.updated_at || new Date().toISOString(),
      },
      parsed_json: parsedResume,
      original_file_retained: false,
    });
  } catch (error) {
    if (isAuthenticationError(error)) return authError();
    console.error('[POST /api/submit] Error:', error);
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Profile submission failed.' },
      { status: 500 }
    );
  }
}

/** Return only this authenticated user's profile; legacy global listings are removed. */
export async function GET(req: NextRequest) {
  if (process.env.NODE_ENV === 'production' && !hasSupabaseServiceRole) return configError();

  try {
    const userId = await getAuthUserId(req);
    const profile = await onboardingDb.getProfile(userId);
    const submissions = profile
      ? [
          {
            id: userId,
            full_name: profile.full_name || '',
            email: '',
            phone: profile.phone || null,
            target_role: profile.target_roles?.[0] || null,
            skills: (profile.resume_skills || []).join(', '),
            resume_file_name: profile.resume_file_name || null,
            resume_url: null,
            created_at: profile.updated_at || new Date().toISOString(),
          },
        ]
      : [];

    return NextResponse.json({ success: true, submissions });
  } catch (error) {
    if (isAuthenticationError(error)) return authError();
    console.error('[GET /api/submit] Error:', error);
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Profile lookup failed.' },
      { status: 500 }
    );
  }
}
