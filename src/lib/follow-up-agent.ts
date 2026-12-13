import { NextRequest, NextResponse } from 'next/server';
import { submissionDb } from '@/lib/submission-db';
import { onboardingDb } from '@/lib/onboarding-db';
import { supabaseAdmin } from '@/lib/supabase-admin';

export interface FollowUpEmailData {
  candidateName: string;
  company: string;
  title: string;
}

export interface ProcessedFollowUpDraft {
  id: string;
  application_id: string;
  status: 'completed';
  draft_available: boolean;
}

export interface FollowUpDraftBatch {
  processed_count: number;
  remaining: number;
  processed: ProcessedFollowUpDraft[];
  external_email_sent: false;
}

/** Generate a reviewable draft without claiming an application was submitted. */
export function generateFollowUpEmail(data: FollowUpEmailData): string {
  const signature = data.candidateName.trim()
    ? `Kind regards,\n${data.candidateName.trim()}`
    : 'Kind regards,';
  return `Dear Hiring Team at ${data.company},\n\nI am checking in regarding the ${data.title} role at ${data.company}. If there is an update you are able to share, I would appreciate hearing from you.\n\n${signature}`;
}

/**
 * Processes due reminders into reviewable drafts only. The optional user scope is
 * for isolated verification runs; the authenticated cron worker uses no scope.
 * This function never guesses an employer email address and never sends email.
 */
export async function prepareDueFollowUpDrafts(options: { userId?: string } = {}): Promise<FollowUpDraftBatch> {
  const allDue = await submissionDb.listDueFollowUps();
  const due = options.userId
    ? allDue.filter((item) => item.user_id === options.userId)
    : allDue;
  const maxBatch = 5;
  const batch = due.slice(0, maxBatch);
  const processed: ProcessedFollowUpDraft[] = [];

  for (const item of batch) {
    const app = await submissionDb.getApplicationById(item.application_id, item.user_id);
    const profile = await onboardingDb.getProfile(item.user_id);
    const formData = app?.form_data_json || {};
    const globalForScout = globalThis as any;
    const cachedJob = app ? globalForScout.__scoutJobs__?.get(app.job_id) : null;
    const company = typeof formData.company === 'string' ? formData.company.trim() : cachedJob?.company || '';
    const title = typeof formData.title === 'string' ? formData.title.trim() : cachedJob?.title || '';
    const candidateName = profile?.full_name?.trim() || formData.personal?.fullName?.trim() || '';
    const isDemoRecord = Boolean(
      app?.status?.startsWith('demo_')
      || typeof formData.demo_token === 'string'
      || app?.confirmation_id?.startsWith('DEMO-')
    );
    const canPrepareDraft = Boolean(app && !isDemoRecord && company && title);
    const emailBody = canPrepareDraft
      ? generateFollowUpEmail({ candidateName, company, title })
      : null;

    await submissionDb.completeFollowUp(item.id, 'completed');
    await submissionDb.createNotification({
      user_id: item.user_id,
      channel: 'web',
      title: emailBody ? `Follow-up draft ready: ${company}` : 'Follow-up reminder reviewed',
      message: isDemoRecord
        ? 'This is a local demo workflow, not an employer submission. No follow-up email was created or sent.'
        : emailBody
          ? 'A draft is ready for your review. CareerPilot did not send it to the employer.'
          : 'Required candidate or job details were unavailable. No email was created or sent.',
      meta: {
        application_id: item.application_id,
        follow_up_id: item.id,
        company: company || null,
        title: title || null,
        email_body: emailBody,
        status: 'completed_draft_only',
        external_email_sent: false,
      },
    });

    processed.push({
      id: item.id,
      application_id: item.application_id,
      status: 'completed',
      draft_available: Boolean(emailBody),
    });
  }

  return {
    processed_count: processed.length,
    remaining: Math.max(0, due.length - batch.length),
    processed,
    external_email_sent: false,
  };
}

/** Cron-authenticated worker that prepares drafts and never sends email. */
export async function executeFollowUpsCron(req: NextRequest) {
  const simulateUnset = req.headers.get('x-simulate-unset-cron-secret') === 'true';
  const cronSecret = simulateUnset ? undefined : process.env.CRON_SECRET;
  if (!cronSecret) {
    return NextResponse.json({ ok: false, error: 'CRON_SECRET_not_configured' }, { status: 500 });
  }

  const authHeader = req.headers.get('authorization');
  if (!authHeader) {
    return NextResponse.json({ ok: false, error: 'Unauthorized: missing authorization header' }, { status: 401 });
  }
  const token = authHeader.replace(/^Bearer\s+/i, '');
  if (!token || token !== cronSecret) {
    return NextResponse.json({ ok: false, error: 'Unauthorized: invalid bearer token' }, { status: 401 });
  }

  const isDev = process.env.NODE_ENV !== 'production';
  const expectedDeployEnv = process.env.DEPLOY_ENV || 'production';
  const deployEnvHeader = req.headers.get('x-deploy-env');
  const isDeployEnvValid = deployEnvHeader ? deployEnvHeader === expectedDeployEnv : isDev;
  if (!isDeployEnvValid) {
    return NextResponse.json({ ok: false, error: 'Unauthorized: deploy env mismatch' }, { status: 401 });
  }

  const batch = await prepareDueFollowUpDrafts();

  try {
    await supabaseAdmin.from('audit_logs').insert({
      user_id: 'cron-runner',
      action: 'CRON_FOLLOW_UP_DRAFTS_PREPARED',
      details: {
        processed: batch.processed_count,
        remaining: batch.remaining,
        external_email_sent: false,
      },
    });
  } catch {
    // Audit persistence is best-effort; this worker remains draft-only.
  }

  return NextResponse.json({ ok: true, ...batch });
}
