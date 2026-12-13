import { NextRequest, NextResponse } from 'next/server';
import { getAuthUserId, isAuthenticationError } from '@/lib/auth-user';
import { submissionDb } from '@/lib/submission-db';

export const dynamic = 'force-dynamic';

function authError() {
  return NextResponse.json({ ok: false, error: 'Authentication required.' }, { status: 401 });
}

/** Inspect only the authenticated user's due follow-ups. */
export async function GET(req: NextRequest) {
  try {
    const userId = await getAuthUserId(req);
    const due = (await submissionDb.listDueFollowUps()).filter((item) => item.user_id === userId);
    return NextResponse.json({ ok: true, due_count: due.length, due_follow_ups: due });
  } catch (error) {
    if (isAuthenticationError(error)) return authError();
    console.error('[GET /api/follow-ups/process] Error:', error);
    return NextResponse.json({ ok: false, error: 'Failed to inspect due follow-ups.' }, { status: 500 });
  }
}

/** Process only the authenticated user's follow-ups. */
export async function POST(req: NextRequest) {
  try {
    const userId = await getAuthUserId(req);
    const due = (await submissionDb.listDueFollowUps()).filter((item) => item.user_id === userId);
    const processed: any[] = [];

    for (const item of due) {
      const app = await submissionDb.getApplicationById(item.application_id, userId);
      const isDemoRecord = Boolean(
        app?.status.startsWith('demo_')
        || typeof app?.form_data_json?.demo_token === 'string'
        || app?.confirmation_id?.startsWith('DEMO-')
      );
      await submissionDb.createNotification({
        user_id: userId,
        channel: 'web',
        title: isDemoRecord ? 'Local workflow follow-up reminder' : 'Follow-up reminder',
        message: isDemoRecord
          ? 'This application was prepared locally. No employer was contacted and no follow-up email was sent.'
          : 'A follow-up reminder is available for review. CareerPilot did not send an email to the employer.',
        meta: {
          application_id: item.application_id,
          demo_token: app?.form_data_json?.demo_token || null,
          follow_up_id: item.id,
          external_email_sent: false,
        },
      });

      const completed = await submissionDb.completeFollowUp(item.id, 'completed');
      if (!completed) throw new Error('Follow-up record was not found for this user.');
      processed.push({
        id: item.id,
        application_id: item.application_id,
        status: completed.status,
      });
    }

    return NextResponse.json({ ok: true, processed_count: processed.length, processed });
  } catch (error) {
    if (isAuthenticationError(error)) return authError();
    console.error('[POST /api/follow-ups/process] Error:', error);
    return NextResponse.json({ ok: false, error: 'Failed to process due follow-ups.' }, { status: 500 });
  }
}
