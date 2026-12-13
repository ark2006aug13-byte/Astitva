import { NextRequest, NextResponse } from 'next/server';
import { getAuthUserEmail, getAuthUserId, isAuthenticationError } from '@/lib/auth-user';
import { onboardingDb, type ScreeningAnswersRecord } from '@/lib/onboarding-db';
import { submissionDb, ApplicationStatus } from '@/lib/submission-db';
import { jobPoolDb } from '@/lib/job-pool-db';
import { runSubmitPipeline } from '@/lib/submit-agent';
import { getLatestParsedResume } from '@/lib/resume-intelligence';
import { supabaseAdmin } from '@/lib/supabase-admin';

export const dynamic = 'force-dynamic';

function isValidContactEmail(value: unknown): value is string {
  return typeof value === 'string'
    && value.trim().length <= 254
    && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

/**
 * POST /api/applications/draft
 * Builds form_data_json from profile + screening + version PDF + cover_letter
 * Enforces duplicate guard unique(user_id, job_id)
 * Branches between approval-required and automatic local preparation based on a real match score and explicit screening answers.
 */
export async function POST(req: NextRequest) {
  try {
    const userId = await getAuthUserId(req);
    const body = await req.json().catch(() => ({}));
    const { job_id, version_id } = body;

    if (typeof job_id !== 'string' || !job_id.trim() || job_id !== job_id.trim() || job_id.length > 200) {
      return NextResponse.json({ ok: false, error: 'A valid job_id is required.' }, { status: 400 });
    }
    if (version_id !== undefined && typeof version_id !== 'string') {
      return NextResponse.json({ ok: false, error: 'version_id must be a string.' }, { status: 400 });
    }

    // 1. Duplicate Guard: if application already exists for (user_id, job_id), return unchanged
    const existing = await submissionDb.getApplicationByJob(userId, job_id);
    if (existing) {
      return NextResponse.json({
        ok: true,
        application: existing,
        duplicate: true,
        message: 'Existing application returned unchanged',
      });
    }

    // 2. Fetch or validate a tailored version belonging to this user and job.
    let version = version_id ? await submissionDb.getResumeVersion(version_id, userId) : null;
    if (!version) version = await submissionDb.getLatestResumeVersionForJob(userId, job_id);
    if (!version || version.job_id !== job_id) {
      return NextResponse.json(
        { ok: false, error: 'Tailor this job first; no matching resume version was found.' },
        { status: 400 }
      );
    }

    // 3. Load explicit profile/resume/screening data. Do not invent missing values.
    const profile = await onboardingDb.getProfile(userId);
    const verifiedEmail = await getAuthUserEmail(req);
    const contactEmail = isValidContactEmail(profile?.email) ? profile.email.trim() : verifiedEmail;
    const parsedResume = await getLatestParsedResume(userId);
    if (!profile?.full_name?.trim() || !contactEmail || !parsedResume) {
      return NextResponse.json(
        { ok: false, error: 'A profile name, valid saved contact email (or verified account email), and current parsed resume are required before drafting.' },
        { status: 400 }
      );
    }

    const preferences = (await onboardingDb.getPreferences(userId)) || {
      user_id: userId,
      mode: 'copilot',
      auto_apply_threshold: 80,
    };
    const screening: ScreeningAnswersRecord = (await onboardingDb.getScreeningAnswers(userId)) || { user_id: userId };

    const screeningData = {
      ...(typeof screening.authorized_to_work === 'boolean' ? { authorized_to_work: screening.authorized_to_work } : {}),
      ...(typeof screening.requires_sponsorship === 'boolean' ? { requires_sponsorship: screening.requires_sponsorship } : {}),
      ...(typeof profile.willing_to_travel === 'boolean' ? { willing_to_travel: profile.willing_to_travel } : {}),
      ...(typeof profile.willing_to_relocate === 'boolean' ? { willing_to_relocate: profile.willing_to_relocate } : {}),
      ...(screening.why_this_role?.trim() ? { why_this_role: screening.why_this_role.trim() } : {}),
      ...(screening.about_yourself?.trim() ? { about_yourself: screening.about_yourself.trim() } : {}),
    };

    const job = await jobPoolDb.getJobById(job_id);
    if (!job) return NextResponse.json({ ok: false, error: 'Job listing not found.' }, { status: 404 });

    // 4. Build application data from saved profile fields and source-grounded resume entries.
    const formDataJson = {
      company: job.company,
      title: job.title,
      personal: {
        fullName: profile.full_name.trim(),
        email: contactEmail,
        phone: profile.phone || '',
        city: profile.city || '',
        country: profile.country || '',
        linkedin: profile.linkedin_url || '',
      },
      screening: screeningData,
      experience: parsedResume.experience.map((item) => ({
        company: item.company,
        title: item.title,
        start: item.start,
        end: item.end,
        summary: item.points.join('\n'),
        points: item.points,
      })),
      education: parsedResume.education,
      pdf_url: version.pdf_url,
      cover_letter: version.cover_letter,
    };

    // 5. Look up an actual match score. Absence of a score never implies a match.
    let score: number | null = null;
    try {
      const { data: match, error } = await supabaseAdmin
        .from('job_matches')
        .select('score')
        .eq('job_id', job_id)
        .eq('user_id', userId)
        .maybeSingle();

      if (!error && typeof match?.score === 'number') score = match.score;
    } catch {
      const globalForScout = globalThis as any;
      const memMatch = globalForScout.__scoutMatches__?.get(`${job_id}_${userId}`);
      if (typeof memMatch?.score === 'number') score = memMatch.score;
    }

    const autoThreshold = preferences.auto_apply_threshold ?? 80;
    const hasExplicitWorkAuthorization = typeof screeningData.authorized_to_work === 'boolean';
    const hasExplicitSponsorshipAnswer = typeof screeningData.requires_sponsorship === 'boolean';
    const isAutopilotEligible = preferences.mode === 'autopilot'
      && score !== null
      && score >= autoThreshold
      && hasExplicitWorkAuthorization
      && hasExplicitSponsorshipAnswer;

    let initialStatus: ApplicationStatus = 'awaiting_approval';
    if (isAutopilotEligible) {
      initialStatus = 'auto_approved';
    }

    // 6. Insert Application row (starts in initialStatus)
    const application = await submissionDb.createApplication({
      user_id: userId,
      job_id,
      version_id: version.id,
      status: initialStatus,
      form_data_json: formDataJson,
    });

    // 7. Branching Actions
    let approvalRequest = null;

    if (!isAutopilotEligible) {
      // Approval is required if the user's match or explicit screening data does not qualify for autopilot.
      approvalRequest = await submissionDb.createApprovalRequest({
        application_id: application.id,
        user_id: userId,
      });

      await submissionDb.createNotification({
        user_id: userId,
        channel: 'web',
        title: 'Application Draft Ready for Review',
        message: `A draft for ${job.title} at ${job.company} is ready for your review. Approval starts local preparation only; no employer is contacted.`,
        meta: { application_id: application.id, job_id },
      });
    } else {
      // Automatic preparation starts only after an actual score and explicit eligibility answers qualify.
      try {
        await supabaseAdmin.from('audit_logs').insert({
          user_id: userId,
          action: 'AUTOPILOT_DEMO_APPROVED',
          details: {
            application_id: application.id,
            job_id,
            score,
            threshold: autoThreshold,
          },
          duration_ms: 0,
        });
      } catch {
        // Fallback
      }

      await submissionDb.createNotification({
        user_id: userId,
        channel: 'web',
        title: 'Automatic Preparation Approved',
        message: `Profile match score ${score}% meets the ${autoThreshold}% threshold, and both screening answers are explicit. Starting local preparation; no employer will be contacted.`,
        meta: { application_id: application.id, job_id },
      });

      // Auto-run local preparation only; this does not contact an employer.
      await runSubmitPipeline(application.id, userId);
    }

    // Re-fetch in case automatic preparation completed the local workflow.
    const finalApp = (await submissionDb.getApplicationById(application.id, userId)) || application;

    return NextResponse.json({
      ok: true,
      application: finalApp,
      approval_request: approvalRequest,
      status: finalApp.status,
    });
  } catch (error: any) {
    if (isAuthenticationError(error)) {
      return NextResponse.json({ ok: false, error: 'Authentication required.' }, { status: 401 });
    }
    console.error('Draft application error:', error);
    return NextResponse.json(
      { ok: false, error: 'Failed to create application draft.' },
      { status: 500 }
    );
  }
}
