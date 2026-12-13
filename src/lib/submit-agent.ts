import { randomInt } from 'node:crypto';
import { submissionDb } from '@/lib/submission-db';
import { onboardingDb } from '@/lib/onboarding-db';
import { supabaseAdmin } from '@/lib/supabase-admin';

export interface SubmitResult {
  ok: boolean;
  status: string;
  error?: string;
  demo_token?: string;
  proof_url?: string | null;
  review_shot?: string | null;
  used?: number;
  cap?: number;
  missing_fields?: string[];
}

/**
 * Stores a generated, clearly-labelled demo receipt in the private `proofs` bucket.
 * This is not an employer screenshot or proof of an external submission.
 */
export async function uploadSubmissionProof(
  userId: string,
  applicationId: string,
  demoToken: string,
  meta: { company: string; title: string; submittedAt?: string }
): Promise<string | null> {
  const submittedAt = meta.submittedAt || new Date().toISOString();
  const company = meta.company;
  const title = meta.title;

  const escapeXml = (value: string) => value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&apos;',
  })[character]!);
  const safeCompany = escapeXml(company.slice(0, 120));
  const safeTitle = escapeXml(title.slice(0, 120));
  const safeSubmittedAt = escapeXml(submittedAt.slice(0, 40));
  const svgProof = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="480" viewBox="0 0 800 480" fill="none">
    <rect width="800" height="480" rx="16" fill="#FBF8F7"/>
    <rect x="20" y="20" width="760" height="440" rx="12" fill="#FFFFFF" stroke="#EFDFDB" stroke-width="2"/>
    <circle cx="68" cy="68" r="26" fill="#ECFDF5"/>
    <path d="M59 68L65 74L77 62" stroke="#059669" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
    <text x="110" y="65" font-family="system-ui, -apple-system, sans-serif" font-size="20" font-weight="bold" fill="#342725">CareerPilot Demo Submission Receipt</text>
    <text x="110" y="85" font-family="system-ui, -apple-system, sans-serif" font-size="13" fill="#6B5B57">Demo workflow receipt; not an employer portal confirmation</text>
    <line x1="45" y1="115" x2="755" y2="115" stroke="#F7EFEC" stroke-width="2"/>
    <rect x="45" y="135" width="710" height="70" rx="8" fill="#F7EFEC"/>
    <text x="65" y="160" font-family="system-ui, -apple-system, sans-serif" font-size="11" font-weight="600" fill="#6F5D59">DEMO CONFIRMATION TOKEN</text>
    <text x="65" y="190" font-family="monospace" font-size="22" font-weight="bold" fill="#BD5D52">${demoToken}</text>
    <text x="45" y="245" font-family="system-ui, -apple-system, sans-serif" font-size="12" font-weight="600" fill="#6B5B57">Target Employer</text>
    <text x="45" y="270" font-family="system-ui, -apple-system, sans-serif" font-size="16" font-weight="bold" fill="#342725">${safeCompany}</text>
    <text x="400" y="245" font-family="system-ui, -apple-system, sans-serif" font-size="12" font-weight="600" fill="#6B5B57">Target Role</text>
    <text x="400" y="270" font-family="system-ui, -apple-system, sans-serif" font-size="16" font-weight="bold" fill="#342725">${safeTitle}</text>
    <text x="45" y="325" font-family="system-ui, -apple-system, sans-serif" font-size="12" font-weight="600" fill="#6B5B57">Timestamp (UTC)</text>
    <text x="45" y="348" font-family="system-ui, -apple-system, sans-serif" font-size="14" fill="#514340">${safeSubmittedAt}</text>
    <text x="400" y="325" font-family="system-ui, -apple-system, sans-serif" font-size="12" font-weight="600" fill="#6B5B57">Workflow Status</text>
    <text x="400" y="348" font-family="system-ui, -apple-system, sans-serif" font-size="14" font-weight="bold" fill="#059669">DEMO FLOW COMPLETED</text>
    <rect x="45" y="385" width="710" height="48" rx="8" fill="#FDEDE9"/>
    <text x="60" y="414" font-family="system-ui, -apple-system, sans-serif" font-size="12" fill="#0E7490">This receipt records a CareerPilot demo workflow only. Confirm receipt directly with the employer.</text>
  </svg>`;

  const fileName = `${userId}/${demoToken}_proof.svg`;
  try {
    const { error: uploadError } = await supabaseAdmin.storage
      .from('proofs')
      .upload(fileName, Buffer.from(svgProof, 'utf-8'), {
        contentType: 'image/svg+xml',
        upsert: true,
      });

    if (!uploadError) {
      // The proofs bucket is private. Deliver it through an authenticated
      // application-owned endpoint which issues a short-lived signed redirect.
      return `/api/applications/${encodeURIComponent(applicationId)}/proof`;
    }
  } catch {
    // Receipt storage is optional in development; do not expose an inline or public fallback.
  }

  return null;
}

/**
 * Cadence Limiter & Submit Agent Pipeline
 */
export async function runSubmitPipeline(
  applicationId: string,
  userId: string,
  options: { simulateOtp?: boolean; forceFailure?: boolean } = {}
): Promise<SubmitResult> {
  // 1. Fetch only the current user's application; this library uses the
  // server-side service-role client and must always enforce ownership itself.
  const app = await submissionDb.getApplicationById(applicationId, userId);
  if (!app) {
    return { ok: false, status: 'not_found', error: 'Application not found' };
  }

  if (app.status === 'demo_completed') {
    return { ok: false, status: app.status, error: 'This demo workflow is already complete.' };
  }
  if (app.status === 'demo_running') {
    return { ok: false, status: app.status, error: 'This demo workflow is already running.' };
  }

  // Guard: the local demo can run only after approval or a fully-qualified autopilot decision.
  const approvalReq = await submissionDb.getApprovalRequestByApplication(applicationId);
  const isApproved = approvalReq?.decision === 'approved';
  const isAutoApproved = app.status === 'auto_approved';

  if (!isApproved && !isAutoApproved) {
    return {
      ok: false,
      status: app.status,
      error: `Cannot submit application in status: ${app.status}`,
    };
  }

  // Missing personal/screening answers must be supplied explicitly; never guess
  // eligibility or candidate data in a submission form.
  const formData = app.form_data_json || {};
  const personal = formData.personal || {};
  const screening = formData.screening || {};
  const missingFields: string[] = [];
  if (typeof personal.fullName !== 'string' || !personal.fullName.trim()) missingFields.push('personal.fullName');
  const emailParts = typeof personal.email === 'string' ? personal.email.trim().split('@') : [];
  if (emailParts.length !== 2 || !emailParts[0] || !emailParts[1]?.includes('.')) missingFields.push('personal.email');
  if (typeof screening.authorized_to_work !== 'boolean') missingFields.push('screening.authorized_to_work');
  if (typeof screening.requires_sponsorship !== 'boolean') missingFields.push('screening.requires_sponsorship');
  if (typeof formData.pdf_url !== 'string' || !formData.pdf_url.startsWith('/api/resume/versions/')) missingFields.push('pdf_url');
  if (missingFields.length) {
    return { ok: false, status: 'needs_input', error: 'missing_required_fields', missing_fields: missingFields };
  }

  let company = typeof formData.company === 'string' ? formData.company.trim() : '';
  let title = typeof formData.title === 'string' ? formData.title.trim() : '';
  if (!company || !title) {
    try {
      const { data: job } = await supabaseAdmin.from('jobs').select('company, title').eq('id', app.job_id).maybeSingle();
      company = company || job?.company || '';
      title = title || job?.title || '';
    } catch {
      // Try the server-side job cache below.
    }
  }
  const cachedJob = (globalThis as any).__scoutJobs__?.get(app.job_id);
  company = company || cachedJob?.company || '';
  title = title || cachedJob?.title || '';
  if (!company || !title) {
    return { ok: false, status: 'needs_input', error: 'job_details_unavailable', missing_fields: ['job.title', 'job.company'] };
  }

  // 2. Fetch User Preferences for Cadence Limit (Daily Cap)
  const prefs = (await onboardingDb.getPreferences(app.user_id)) || {
    user_id: app.user_id,
    daily_cap: 5,
  };
  const dailyCap = prefs.daily_cap || 5;

  // Check & Increment Cadence Limiter (Key: submit:<userId>:<date>)
  const cadence = submissionDb.checkAndIncrementDailyCadence(app.user_id, dailyCap);
  if (!cadence.ok) {
    return {
      ok: false,
      status: app.status,
      error: 'daily_cap_reached',
      used: cadence.used,
      cap: cadence.cap,
    };
  }

  // 3. Transition to an explicitly local-only demo state.
  await submissionDb.updateApplication(applicationId, { status: 'demo_running' });
  await submissionDb.addApplicationEvent(applicationId, 'demo_workflow_started', {
    target: 'careerpilot-demo',
    external_submission: false,
    demo_runs_today: cadence.used,
    daily_demo_cap: cadence.cap,
  });

  // Optional demo-only challenge. It is not connected to employer MFA.
  if (options.simulateOtp) {
    await submissionDb.updateApplication(applicationId, { status: 'demo_paused' });
    await submissionDb.addApplicationEvent(applicationId, 'demo_challenge_required', {
      message: 'Simulated verification step; no employer portal was contacted.',
    });
    await submissionDb.createNotification({
      user_id: app.user_id,
      channel: 'web',
      title: 'Demo Workflow Paused',
      message: 'A simulated verification step is waiting. This is not an employer MFA request.',
      meta: { application_id: applicationId, demo_only: true },
    });
    return {
      ok: true,
      status: 'demo_paused',
      error: 'Demo verification step required',
    };
  }

  // Optional failure path for exercising local demo UI; no portal retry or manual dispatch occurs.
  if (options.forceFailure) {
    await submissionDb.updateApplication(applicationId, { status: 'demo_failed' });
    await submissionDb.addApplicationEvent(applicationId, 'demo_workflow_failed', {
      error: 'Simulated failure; no external submission was attempted.',
    });
    await submissionDb.createNotification({
      user_id: app.user_id,
      channel: 'web',
      title: 'Demo Workflow Failed',
      message: 'The local demo flow stopped. No employer portal was contacted and no application was sent.',
      meta: { application_id: applicationId, demo_only: true },
    });
    return {
      ok: false,
      status: 'demo_failed',
      error: 'Demo workflow failed; no employer submission occurred.',
    };
  }

  // 4. Record the local demo steps. No remote form is opened or submitted.
  await submissionDb.addApplicationEvent(applicationId, 'demo_personal_data_ready', {
    fields: ['name', 'contact email', 'phone', 'location'],
  });

  await submissionDb.addApplicationEvent(applicationId, 'demo_experience_data_ready', {
    rows: Array.isArray(formData.experience) ? formData.experience.length : 0,
  });

  await submissionDb.addApplicationEvent(applicationId, 'demo_screening_data_ready', {
    has_work_authorization_answer: typeof screening.authorized_to_work === 'boolean',
    has_sponsorship_answer: typeof screening.requires_sponsorship === 'boolean',
  });

  await submissionDb.addApplicationEvent(applicationId, 'demo_tailored_resume_ready', {
    has_private_pdf_route: typeof formData.pdf_url === 'string',
  });

  await submissionDb.addApplicationEvent(applicationId, 'demo_review_ready', {
    external_submission: false,
  });

  // 5. Complete the local demo flow. The token is not an employer confirmation.
  const demoToken = `DEMO-${randomInt(100000, 1_000_000)}`;
  const proofUrl = await uploadSubmissionProof(app.user_id, applicationId, demoToken, {
    company,
    title,
  });

  await submissionDb.updateApplication(applicationId, {
    status: 'demo_completed',
    form_data_json: { ...formData, demo_token: demoToken },
    proof_url: proofUrl,
    review_shot: null,
  });

  await submissionDb.addApplicationEvent(applicationId, 'demo_workflow_completed', {
    demo_token: demoToken,
    proof_url: proofUrl,
    external_submission: false,
  });

  await submissionDb.createNotification({
    user_id: app.user_id,
    channel: 'web',
    title: `CareerPilot demo complete: ${company}`,
    message: `The local demo workflow finished for ${title} at ${company}. No employer portal was contacted and no application was sent. Demo token: ${demoToken}. No employer follow-up was scheduled.`,
    meta: {
      demo_token: demoToken,
      application_id: applicationId,
      proof_url: proofUrl,
      external_submission: false,
    },
  });

  return {
    ok: true,
    status: 'demo_completed',
    demo_token: demoToken,
    proof_url: proofUrl,
    review_shot: null,
    used: cadence.used,
    cap: cadence.cap,
  };
}
