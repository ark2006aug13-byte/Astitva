import { NextRequest, NextResponse } from 'next/server';
import { getAuthUserId, isAuthenticationError } from '@/lib/auth-user';
import { submissionDb } from '@/lib/submission-db';
import { hasSupabaseServiceRole, supabaseAdmin } from '@/lib/supabase-admin';
import { getLocalTailoredResume } from '@/lib/local-resume-storage';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const userId = await getAuthUserId(req);
    const { id: versionId } = await params;
    const version = await submissionDb.getResumeVersion(versionId, userId);

    if (!version || !version.pdf_url?.startsWith('/api/resume/versions/')) {
      return NextResponse.json({ ok: false, error: 'Resume version not found.' }, { status: 404 });
    }
    if (!hasSupabaseServiceRole) {
      if (process.env.NODE_ENV === 'production') {
        return NextResponse.json({ ok: false, error: 'Private resume storage is not configured.' }, { status: 503 });
      }

      const localPdf = getLocalTailoredResume(userId, versionId);
      if (!localPdf) {
        return NextResponse.json({ ok: false, error: 'Resume file is unavailable.' }, { status: 404 });
      }
      return new NextResponse(Buffer.from(localPdf), {
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Disposition': 'inline; filename="careerpilot-resume.pdf"',
          'Cache-Control': 'private, no-store, max-age=0',
          'Referrer-Policy': 'no-referrer',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }

    // The key format is generated server-side from this user's own stored version.
    const objectPath = `${version.user_id}/${version.job_id}_${version.id}.pdf`;
    const { data, error } = await supabaseAdmin.storage
      .from('tailored-resumes')
      .createSignedUrl(objectPath, 60);

    if (error || !data?.signedUrl) {
      return NextResponse.json({ ok: false, error: 'Resume file is unavailable.' }, { status: 404 });
    }

    return NextResponse.redirect(data.signedUrl, {
      headers: {
        'Cache-Control': 'private, no-store, max-age=0',
        'Referrer-Policy': 'no-referrer',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    if (isAuthenticationError(error)) {
      return NextResponse.json({ ok: false, error: 'Authentication required.' }, { status: 401 });
    }
    console.error('[GET /api/resume/versions/:id/file] Error:', error);
    return NextResponse.json({ ok: false, error: 'Could not retrieve resume file.' }, { status: 500 });
  }
}
