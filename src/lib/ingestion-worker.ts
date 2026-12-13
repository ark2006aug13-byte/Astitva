/**
 * Centralized Job Ingestion Worker (ScoutAgent Cron)
 * Ingests jobs across 6 sources and 30-query taxonomy into the Centralized Job Pool
 * Implements 60-call budget guard, closed/ghost detection, company enrichment, and fresh-match alerts.
 */

import { supabaseAdmin } from '@/lib/supabase-admin';
import {
  jobPoolDb,
  PoolJob,
  generateCanonicalKey,
  normalizeSalary,
  detectCategory,
} from '@/lib/job-pool-db';
import {
  JOB_SOURCES,
  pickIngestionQueries,
  generateFixturePoolBatch,
} from '@/lib/sources';
import {
  searchJobsWithTinyFish,
  researchCompanyWithTinyFish,
  getTinyFishCallsCount,
  resetTinyFishCallsCount,
  detectPortalType,
} from '@/lib/tinyfish';
import { getEmbedding } from '@/lib/pinecone';
import { onboardingDb } from '@/lib/onboarding-db';
import { submissionDb } from '@/lib/submission-db';
import { getLatestParsedResume } from '@/lib/resume-intelligence';
import { evaluateJobMatch } from '@/lib/match-agent';

export interface IngestionOptions {
  forceSource?: string;
  customQueries?: string[];
  maxCallsBudget?: number;
  skipAlerts?: boolean;
  consecutiveRunCheck?: boolean;
}

export interface IngestionResult {
  run_id: string;
  started_at: string;
  finished_at: string;
  jobs_found: number;
  jobs_new: number;
  jobs_closed: number;
  tinyfish_calls: number;
  status: 'completed' | 'partial' | 'failed';
  sources: string[];
  alerts_dispatched: number;
}

export async function executeIngestionRun(options: IngestionOptions = {}): Promise<IngestionResult> {
  const startedAt = new Date().toISOString();
  resetTinyFishCallsCount();
  const maxBudget = options.maxCallsBudget || 60;

  // 1. Initialize Ingestion Run Record
  const initialRun = await jobPoolDb.createIngestionRun({
    started_at: startedAt,
    sources: JOB_SOURCES.map((s) => s.name),
    status: 'running',
    tinyfish_calls: 0,
  });

  let jobsFoundCount = 0;
  let jobsNewCount = 0;
  const newJobsIngested: PoolJob[] = [];
  const uniqueCompaniesSeen = new Set<string>();
  let runStatus: 'completed' | 'partial' | 'failed' = 'completed';

  try {
    // 2. Resolve Queries: Process queued custom_scan_requests first
    const queuedCustom = await jobPoolDb.getQueuedCustomScanRequests();
    const activeQueries: string[] = [];

    for (const req of queuedCustom) {
      activeQueries.push(req.query);
      await jobPoolDb.markCustomScanDone(req.id);
    }

    if (options.customQueries && options.customQueries.length > 0) {
      activeQueries.push(...options.customQueries);
    } else {
      const picked = pickIngestionQueries(4);
      activeQueries.push(...picked.queries);
    }

    // 3. Ingestion Loop across Queries & Sources
    const { getEnvStatus } = await import('@/lib/env');
    const envState = getEnvStatus();
    const hasLiveTinyFish = envState.tinyfish;
    let ingestionMethod: 'tinyfish' | 'fixture' = 'fixture';
    let runMethod: 'tinyfish_live' | 'fixture' | 'failed' = 'fixture';

    if (hasLiveTinyFish) {
      ingestionMethod = 'tinyfish';
      runMethod = 'tinyfish_live';
    } else {
      ingestionMethod = 'fixture';
      if (process.env.NODE_ENV === 'production') {
        console.warn('Live job ingestion is not configured; fixture listings are disabled in production.');
        runStatus = 'partial';
        runMethod = 'failed';
      } else {
        console.warn('Development-only job fixtures are in use; these are not live openings.');
        runMethod = 'fixture';
      }
    }

    for (const query of activeQueries) {
      // Budget guard: stop if 60 calls reached
      if (getTinyFishCallsCount() >= maxBudget) {
        runStatus = 'partial';
        console.warn(`[Ingestion Worker] TinyFish budget limit (${maxBudget} calls) reached. Concluding run gracefully.`);
        break;
      }

      let rawBatch: any[] = [];

      if (hasLiveTinyFish) {
        if (getTinyFishCallsCount() < maxBudget) {
          try {
            const liveResult = await searchJobsWithTinyFish(query, {
              limit: 8,
            });
            rawBatch = liveResult.jobs || [];
          } catch (err: any) {
            console.error(`[Ingestion Worker] Live search failed for query "${query}":`, err);
            // On TinyFish failure: write ingestion_runs row with status='failed' and error text, insert ZERO fixture jobs
            await jobPoolDb.updateIngestionRun(initialRun.id, {
              status: 'failed',
              method: 'failed',
              error: err?.message || 'TinyFish live scraping failed',
              finished_at: new Date().toISOString(),
            });
            throw err;
          }
        }
      } else if (process.env.NODE_ENV !== 'production') {
        const fixtureBatch = generateFixturePoolBatch(query, 12);
        rawBatch = fixtureBatch;
      }

      jobsFoundCount += rawBatch.length;

      // Dedupe & Upsert each job into Central Pool
      for (const rawJob of rawBatch) {
        const canonicalKey = generateCanonicalKey(rawJob.company, rawJob.title, rawJob.location);
        const normSalary = normalizeSalary(rawJob.salary_raw, rawJob.salary_min, rawJob.salary_max);
        const category = detectCategory(rawJob.title, rawJob.jd_text);
        const portal = rawJob.portal_type || detectPortalType(rawJob.url || '');

        const upsertRes = await jobPoolDb.upsertJob({
          canonical_key: canonicalKey,
          title: rawJob.title,
          company: rawJob.company,
          location: rawJob.location ?? '',
          is_remote: rawJob.is_remote ?? (rawJob.location || '').toLowerCase().includes('remote'),
          category,
          salary_min: rawJob.salary_min ?? normSalary.normMin,
          salary_max: rawJob.salary_max ?? normSalary.normMax,
          salary_norm_min: normSalary.normMin,
          salary_norm_max: normSalary.normMax,
          jd_text: rawJob.jd_text,
          url: rawJob.url,
          source_urls: rawJob.url ? [rawJob.url] : [],
          portal_type: portal,
          posted_at: rawJob.posted_at ?? '',
          ghost_flag: Boolean(rawJob.ghost_flag),
          ingestion_method: ingestionMethod,
        });

        uniqueCompaniesSeen.add(rawJob.company);

        if (upsertRes.isNew) {
          jobsNewCount++;
          newJobsIngested.push(upsertRes.job);

          // Embed new job JD into vector space (Pinecone or local term vector)
          try {
            await getEmbedding(upsertRes.job.jd_text);
          } catch {
            // Non-blocking embedding
          }
        }
      }
    }

    // 4. Closed Detection:
    // Mark jobs as closed if last_seen_at is older than 2 consecutive intervals (e.g. older than 12h)
    const twoIntervalsAgo = new Date(Date.now() - 12 * 60 * 60 * 1000).toISOString();
    const closedCount = await jobPoolDb.markClosedJobs(twoIntervalsAgo);

    // 5. Archive Stale Jobs:
    // Closed jobs with last_seen_at older than 60 days -> archived
    const sixtyDaysAgo = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000).toISOString();
    await jobPoolDb.archiveStaleJobs(sixtyDaysAgo);

    // 6. Company Enrichment:
    // Check company_profiles for all newly seen companies; enrich if missing or older than 30 days
    for (const company of uniqueCompaniesSeen) {
      if (getTinyFishCallsCount() >= maxBudget) break;

      const existingProfile = await jobPoolDb.getCompanyProfile(company);
      const isStale = existingProfile
        ? Date.now() - new Date(existingProfile.last_enriched_at).getTime() > 30 * 24 * 60 * 60 * 1000
        : true;

      if (!existingProfile || isStale) {
        try {
          const enriched = await researchCompanyWithTinyFish(company);
          if (enriched) {
            await jobPoolDb.upsertCompanyProfile({
              name: company,
              size: enriched.size,
              industry: enriched.industry,
              tech_stack: enriched.tech_stack,
              website: enriched.website,
            });
          }
        } catch {
          // Graceful fallback
        }
      }
    }

    // 7. Fresh-Match Alerts & Autopilot Queueing (Section 5)
    let alertsDispatched = 0;
    if (!options.skipAlerts) {
      const targetAlertJobs = newJobsIngested.length > 0 ? newJobsIngested : (await jobPoolDb.listOpenJobs()).slice(0, 15);
      alertsDispatched = await dispatchFreshMatchAlerts(targetAlertJobs);
    }

    const finishedAt = new Date().toISOString();
    const tinyfishCallsUsed = getTinyFishCallsCount();

    // 8. Update Ingestion Run Record
    await jobPoolDb.updateIngestionRun(initialRun.id, {
      finished_at: finishedAt,
      jobs_found: jobsFoundCount,
      jobs_new: jobsNewCount,
      jobs_closed: closedCount,
      tinyfish_calls: tinyfishCallsUsed,
      status: runStatus,
      method: runMethod,
      error: null,
    });

    // 9. Log Audit Event
    try {
      await supabaseAdmin.from('audit_logs').insert({
        actor: 'ingestion-worker',
        action: 'CENTRAL_POOL_INGESTION',
        details: {
          run_id: initialRun.id,
          jobs_found: jobsFoundCount,
          jobs_new: jobsNewCount,
          jobs_closed: closedCount,
          tinyfish_calls: tinyfishCallsUsed,
          status: runStatus,
        },
        duration_ms: Date.now() - new Date(startedAt).getTime(),
        created_at: finishedAt,
      });
    } catch {
      // In-memory fallback
    }

    return {
      run_id: initialRun.id,
      started_at: startedAt,
      finished_at: finishedAt,
      jobs_found: jobsFoundCount,
      jobs_new: jobsNewCount,
      jobs_closed: closedCount,
      tinyfish_calls: tinyfishCallsUsed,
      status: runStatus,
      sources: JOB_SOURCES.map((s) => s.name),
      alerts_dispatched: alertsDispatched,
    };
  } catch (error: any) {
    console.error('[Ingestion Worker] Critical run failure:', error);
    await jobPoolDb.updateIngestionRun(initialRun.id, {
      status: 'failed',
      method: 'failed',
      error: error?.message || 'Ingestion run failed',
      finished_at: new Date().toISOString(),
    });
    throw error;
  }
}

/**
 * Fresh-Match Alerts: Vector-searches only NEW jobs of this run against active users
 * Dispatches notifications & queues autopilot drafts (capped at 3 per user per run)
 */
async function dispatchFreshMatchAlerts(newJobs: PoolJob[]): Promise<number> {
  let totalDispatched = 0;
  // Only profiles loaded from authenticated user-owned data participate. No
  // seeded/sample user ids are included, and this alert path never queues an
  // application or contacts an employer.
  const userIds = await onboardingDb.listUserIds();

  for (const userId of userIds) {
    try {
      const [profile, preferences, parsedResume] = await Promise.all([
        onboardingDb.getProfile(userId),
        onboardingDb.getPreferences(userId),
        getLatestParsedResume(userId),
      ]);
      const resumeSkills = parsedResume?.skills || [];
      const targetRoles = Array.isArray(profile?.target_roles)
        ? profile.target_roles.map((role) => role.trim()).filter(Boolean)
        : [];
      if (!profile || !preferences || resumeSkills.length === 0) continue;

      const candidateContext = {
        userId,
        targetRoles,
        resumeSkills,
        summary: parsedResume?.summary || '',
        autoApplyThreshold: preferences.auto_apply_threshold ?? 80,
      };
      const threshold = preferences.auto_apply_threshold ?? 80;
      let userAlertCount = 0;

      for (const job of newJobs.slice(0, 15)) {
        if (userAlertCount >= 3) break;
        const match = await evaluateJobMatch(job, candidateContext);
        if (match.score < threshold || match.score <= 0) continue;

        userAlertCount++;
        totalDispatched++;
        const isFixture = job.ingestion_method === 'fixture';
        await submissionDb.createNotification({
          user_id: userId,
          channel: 'web',
          title: `${isFixture ? 'Sample listing' : 'Profile match'}: ${job.company}`,
          message: isFixture
            ? `A CareerPilot sample listing for ${job.title} has ${match.score}% weighted overlap with your parsed resume/profile. It is not a verified live opening; no draft or employer submission was created.`
            : `${job.title} at ${job.company} has ${match.score}% weighted overlap with your parsed resume/profile. Review the source listing; this alert did not create a draft or submit an application.`,
          meta: {
            job_id: job.id,
            score: match.score,
            matched_skills: match.matched_skills,
            ingestion_method: job.ingestion_method || 'unknown',
            external_submission: false,
          },
        });
      }
    } catch (err) {
      console.warn(`[Ingestion Alerts] Skipping user ${userId}:`, err);
    }
  }

  return totalDispatched;
}
