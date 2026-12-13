import { NextRequest, NextResponse } from 'next/server';
import { getAuthUserId } from '@/lib/auth-user';
import { submissionDb } from '@/lib/submission-db';
import { runSubmitPipeline } from '@/lib/submit-agent';

export const dynamic = 'force-dynamic';

/**
 * POST /api/applications/[id]/submit
 * Runs local preparation for an approved application.
 * It does not contact employer sites. Enforces a per-day processing limit.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const userId = await getAuthUserId(req);
    const { id: applicationId } = await params;
    const body = await req.json().catch(() => ({}));
    const { simulateOtp, forceFailure } = body;

    if (!applicationId) {
      return NextResponse.json({ ok: false, error: 'Application ID is required' }, { status: 400 });
    }

    const application = await submissionDb.getApplicationById(applicationId, userId);
    if (!application) {
      return NextResponse.json({ ok: false, error: 'Application not found' }, { status: 404 });
    }

    const result = await runSubmitPipeline(applicationId, userId, {
      simulateOtp: Boolean(simulateOtp),
      forceFailure: Boolean(forceFailure),
    });

    if (!result.ok && result.error === 'daily_cap_reached') {
      return NextResponse.json(
        {
          ok: false,
          error: 'daily_cap_reached',
          used: result.used,
          cap: result.cap,
          message: `Daily preparation limit reached (${result.used}/${result.cap}). No employer submissions are made by this workflow.`,
        },
        { status: 429 }
      );
    }

    if (!result.ok) {
      return NextResponse.json(
        {
          ok: false,
          status: result.status,
          error: result.error || 'Local preparation did not complete. No employer was contacted.',
        },
        { status: 400 }
      );
    }

    return NextResponse.json({
      ok: true,
      status: result.status,
      demo_token: result.demo_token,
      proof_url: result.proof_url,
      review_shot: result.review_shot,
      used: result.used,
      cap: result.cap,
    });
  } catch (error: any) {
    console.error('Submit application error:', error);
    return NextResponse.json(
      { ok: false, error: error?.message || 'Local preparation failed. No employer was contacted or application sent.' },
      { status: 500 }
    );
  }
}
