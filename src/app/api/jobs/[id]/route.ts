import { NextRequest, NextResponse } from 'next/server';
import { getAuthUserId, isAuthenticationError } from '@/lib/auth-user';
import { jobPoolDb, PoolJob } from '@/lib/job-pool-db';
import { onboardingDb } from '@/lib/onboarding-db';
import { getLatestParsedResume } from '@/lib/resume-intelligence';
import { createMatchFingerprint, evaluateJobMatch, MATCH_SCORING_VERSION } from '@/lib/match-agent';
import { computeJobCosineScore } from '@/lib/pinecone';
import { submissionDb } from '@/lib/submission-db';

export const dynamic = 'force-dynamic';

/**
 * GET /api/jobs/[id]
 * Returns rich job details, company profile, user match data,
 * market context panel aggregates (median salary >=10 pool jobs, sparkline len 8, hot skills),
 * 4 similar jobs, and user application status.
 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const userId = await getAuthUserId(req);

    // 1. Fetch Job from Pool or global store
    let job = await jobPoolDb.getJobById(id);

    if (!job) {
      // Check in-memory scout store fallback
      const globalScout = (globalThis as any).__scoutJobs__;
      if (globalScout && globalScout.has(id)) {
        const sJob = globalScout.get(id);
        const upsertRes = await jobPoolDb.upsertJob({
          id,
          title: sJob.title,
          company: sJob.company,
          location: sJob.location,
          salary_min: sJob.salary_min,
          salary_max: sJob.salary_max,
          jd_text: sJob.jd_text,
          url: sJob.url,
          portal_type: sJob.portal_type,
          posted_at: sJob.posted_at,
          ghost_flag: sJob.ghost_flag,
        });
        job = upsertRes.job;
      }
    }

    if (!job) {
      return NextResponse.json({ error: 'Job listing not found.' }, { status: 404 });
    }

    // 2. Fetch or Enrich Company Profile
    const companyProfile = await jobPoolDb.getCompanyProfile(job.company);

    // 3. User Match Data (source-grounded parsed resume + explicit profile roles).
    let matchData: any = null;
    const [profile, parsedResume, preferences] = await Promise.all([
      onboardingDb.getProfile(userId),
      getLatestParsedResume(userId),
      onboardingDb.getPreferences(userId),
    ]);
    const resumeSkills = parsedResume?.skills || [];
    if (resumeSkills.length > 0) {
      const jobContext = {
        id: job.id,
        title: job.title,
        company: job.company,
        location: job.location,
        jd_text: job.jd_text,
      };
      const candidateContext = {
        userId,
        targetRoles: Array.isArray(profile?.target_roles) ? profile.target_roles : [],
        resumeSkills,
        summary: parsedResume?.summary || '',
        autoApplyThreshold: preferences?.auto_apply_threshold ?? 80,
      };
      const expectedFingerprint = createMatchFingerprint(jobContext, candidateContext);
      const cached = await jobPoolDb.getJobMatchCache(userId, job.id);
      if (
        cached?.scoring_version === MATCH_SCORING_VERSION &&
        cached.candidate_fingerprint === expectedFingerprint
      ) {
        matchData = {
          score: cached.score,
          band: cached.band,
          matched_skills: cached.matched_skills,
          missing_skills: cached.missing_skills,
          reasons: cached.reasons,
        };
      } else {
        const evaluated = await evaluateJobMatch(jobContext, candidateContext);
        matchData = {
          score: evaluated.score,
          band: evaluated.band,
          matched_skills: evaluated.matched_skills,
          missing_skills: evaluated.missing_skills,
          reasons: evaluated.reasons,
          ats_score: evaluated.ats_score,
          explainability: evaluated.explainability,
        };

        await jobPoolDb.saveJobMatchCache({
          user_id: userId,
          job_id: job.id,
          score: evaluated.score,
          band: evaluated.band,
          matched_skills: evaluated.matched_skills,
          missing_skills: evaluated.missing_skills,
          reasons: evaluated.reasons,
          scoring_version: MATCH_SCORING_VERSION,
          candidate_fingerprint: expectedFingerprint,
          computed_at: new Date().toISOString(),
        });
      }
    }

    // 4. Market Context (Aggregated from Pool >=10 jobs)
    const marketContext = await jobPoolDb.getMarketContext(job.category, job.location);

    // 5. Similar Jobs (4 neighbors from pool)
    const allOpen = await jobPoolDb.listOpenJobs();
    const candidateSimilar = allOpen.filter((j) => j.id !== job!.id);
    const scoredSimilar: Array<{ job: PoolJob; sim: number }> = [];

    for (const other of candidateSimilar.slice(0, 20)) {
      const sim = await computeJobCosineScore(job.jd_text, other.jd_text);
      scoredSimilar.push({ job: other, sim });
    }

    scoredSimilar.sort((a, b) => b.sim - a.sim);
    const similarJobs = scoredSimilar.slice(0, 4).map((s) => ({
      id: s.job.id,
      title: s.job.title,
      company: s.job.company,
      location: s.job.location,
      salary_norm_min: s.job.salary_norm_min,
      salary_norm_max: s.job.salary_norm_max,
      portal_type: s.job.portal_type,
      similarity_pct: Math.round(s.sim * 100),
    }));

    // 6. User Application Status (if already applied)
    let applicationStatus: any = null;
    if (userId) {
      const userApps = await submissionDb.listApplications(userId);
      const app = userApps.find((a) => a.job_id === job!.id);
      if (app) {
        applicationStatus = {
          application_id: app.id,
          status: app.status,
          demo_token: app.form_data_json?.demo_token
            || (app.status === 'demo_completed' && app.confirmation_id?.startsWith('DEMO-') ? app.confirmation_id : null),
          confirmation_id: app.status === 'submitted' || app.status === 'confirmed' ? app.confirmation_id || null : null,
          proof_url: app.status === 'demo_completed' ? app.proof_url || null : null,
          created_at: app.created_at,
        };
      }
    }

    // 7. Posting dates remain unknown when absent or invalid.
    const now = Date.now();
    const postedTime = Date.parse(job.posted_at || '');
    const hasPostedTime = Number.isFinite(postedTime) && postedTime <= now;
    const hoursOld = hasPostedTime ? Math.max(0, Math.round((now - postedTime) / 3600000)) : null;
    let freshnessBadge: 'fresh' | 'recent' | 'stale' | 'unknown' = 'unknown';
    if (hoursOld !== null && hoursOld <= 48) freshnessBadge = 'fresh';
    else if (hoursOld !== null && hoursOld > 21 * 24) freshnessBadge = 'stale';
    else if (hoursOld !== null) freshnessBadge = 'recent';

    const postedAge = hoursOld === null
      ? 'Posting date unavailable'
      : hoursOld < 24 ? `posted ${hoursOld}h ago` : `posted ${Math.round(hoursOld / 24)}d ago`;

    return NextResponse.json({
      job: {
        ...job,
        posted_age: postedAge,
        freshness_badge: freshnessBadge,
        ingestion_method: job.ingestion_method || 'unknown',
      },
      company_profile: companyProfile,
      match: matchData,
      market_context: marketContext,
      similar_jobs: similarJobs,
      application_status: applicationStatus,
    });
  } catch (error: any) {
    if (isAuthenticationError(error)) {
      return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
    }
    console.error('Job detail route error:', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to fetch job detail' },
      { status: 500 }
    );
  }
}
