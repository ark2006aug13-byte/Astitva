import { NextRequest, NextResponse } from 'next/server';
import { getAuthUserId, isAuthenticationError } from '@/lib/auth-user';
import { jobPoolDb, PoolJob, CompanyProfile } from '@/lib/job-pool-db';
import { setMatchingContext } from '@/lib/tinyfish';
import { onboardingDb } from '@/lib/onboarding-db';
import { getLatestParsedResume } from '@/lib/resume-intelligence';
import { createMatchFingerprint, evaluateJobMatch, MATCH_SCORING_VERSION } from '@/lib/match-agent';
import { computeJobCosineScore } from '@/lib/pinecone';
import { submissionDb } from '@/lib/submission-db';
import { JoinedJobMatch } from '@/lib/scout-agent';
import { generateFixturePoolBatch } from '@/lib/sources';

export const dynamic = 'force-dynamic';

export interface EnrichedJobMatch extends JoinedJobMatch {
  company_profile?: CompanyProfile | null;
  posted_age?: string;
  freshness_badge?: 'fresh' | 'recent' | 'stale' | 'unknown';
  is_remote?: boolean;
  category?: string;
  salary_norm_min?: number | null;
  salary_norm_max?: number | null;
  source_urls?: string[];
}

// User Profile Embedding Cache (24h)
const globalForVectorCache = globalThis as unknown as {
  __userEmbeddingCache__?: Map<string, { summary: string; timestamp: number }>;
};
const userEmbeddingCache = globalForVectorCache.__userEmbeddingCache__ ?? new Map();
globalForVectorCache.__userEmbeddingCache__ = userEmbeddingCache;

// Curated sample listings for local development
const CURATED_SAMPLE_JOBS = [
  {
    canonical_key: 'stripe-staff-systems-engineer-bengaluru',
    title: 'Staff Systems Engineer',
    company: 'Stripe',
    location: 'Bengaluru, India',
    is_remote: true,
    salary_min: 3800000,
    salary_max: 5400000,
    category: 'backend',
    portal_type: 'greenhouse',
    url: 'https://boards.greenhouse.io/stripe/jobs/591024',
    ingestion_method: 'fixture' as const,
    days_old: 1,
    jd_text: `About Stripe:
Stripe is a financial infrastructure platform for the internet. Millions of companies—from the world's largest enterprises to the most ambitious startups—use Stripe to accept payments, grow their revenue, and accelerate new business opportunities.

About the Role:
We are looking for a Staff Systems Engineer to lead the architecture of our core distributed transaction engines. You will design and operate mission-critical payment infrastructure with 99.999% availability.

Requirements:
• 6+ years designing large-scale distributed systems in Go, TypeScript, or Node.js.
• Deep expertise in System Design, high-throughput microservices, and PostgreSQL database sharding.
• Strong proficiency with Docker containerization, AWS cloud infrastructure, and zero-downtime deployment pipelines.
• Track record of technical leadership, architectural RFCs, and mentoring senior engineers.

Compensation:
• Base Salary: ₹38.0L - ₹54.0L LPA plus generous Stripe equity and comprehensive health coverage.`
  },
  {
    canonical_key: 'razorpay-senior-backend-architect-bengaluru',
    title: 'Senior Backend Architect',
    company: 'Razorpay',
    location: 'Bengaluru, India',
    is_remote: false,
    salary_min: 3200000,
    salary_max: 4800000,
    category: 'backend',
    portal_type: 'lever',
    url: 'https://jobs.lever.co/razorpay/784192',
    ingestion_method: 'fixture' as const,
    days_old: 2,
    jd_text: `About Razorpay:
Razorpay is India's leading full-stack financial services company, powering online payments for hundreds of thousands of businesses across the subcontinent.

About the Role:
As a Senior Backend Architect on our Core Payments & Settlements team, you will build next-generation payment routing and settlement pipelines processing over 10,000 transactions per second.

Requirements:
• Extensive hands-on experience with Go, Node.js, and PostgreSQL in distributed production environments.
• Proven mastery in System Design, event-driven microservices architecture, and Docker containerized deployments.
• Experience with cloud scalability on AWS, distributed caching with Redis, and financial reconciliation.
• Passion for engineering excellence, rigorous observability, and automated testing.

Compensation:
• Base Salary: ₹32.0L - ₹48.0L CTC + ESOPs + flexible wellness allowance.`
  },
  {
    canonical_key: 'vercel-staff-full-stack-engineer-remote',
    title: 'Staff Full Stack Engineer',
    company: 'Vercel',
    location: 'Remote',
    is_remote: true,
    salary_min: 3600000,
    salary_max: 5500000,
    category: 'fullstack',
    portal_type: 'greenhouse',
    url: 'https://boards.greenhouse.io/vercel/jobs/619024',
    ingestion_method: 'fixture' as const,
    days_old: 1,
    jd_text: `About Vercel:
Vercel is the platform for frontend developers, providing the speed and reliability innovators need to create at the moment of inspiration. We are the creators of Next.js.

About the Role:
We are seeking a Staff Full Stack Engineer to lead initiatives across our developer platform, Turbopack, and Next.js server components ecosystem.

Requirements:
• Deep technical mastery of TypeScript, React, and Node.js with extensive production architecture experience.
• Solid background in System Design, edge runtime environments, and AWS cloud services.
• Experience building developer tooling, SDKs, or high-performance web applications.
• Strong communication skills and enthusiasm for open-source developer communities.

Compensation:
• ₹36.0L - ₹55.0L LPA / $160,000 - $210,000 + Vercel equity + home office stipend.`
  },
  {
    canonical_key: 'swiggy-principal-systems-engineer-bengaluru',
    title: 'Principal Systems Engineer',
    company: 'Swiggy',
    location: 'Bengaluru, India',
    is_remote: false,
    salary_min: 3400000,
    salary_max: 5000000,
    category: 'backend',
    portal_type: 'custom',
    url: 'https://careers.swiggy.com/openings/92841',
    ingestion_method: 'fixture' as const,
    days_old: 2,
    jd_text: `About Swiggy:
Swiggy is India's pioneering on-demand convenience platform, connecting millions of consumers with restaurants, grocery stores, and essential services in minutes.

About the Role:
Join the Core Dispatch & Logistics Platform as a Principal Systems Engineer. You will design resilient real-time routing engines operating under extreme peak traffic spikes.

Requirements:
• 7+ years building high-concurrency distributed platforms with Go and System Design principles.
• Proficient in AWS, Docker, distributed caching, and microservices resilience patterns.
• Experience architecting high-throughput event processing and spatial indexing.

Compensation:
• ₹34.0L - ₹50.0L CTC + performance bonus + stock options.`
  },
  {
    canonical_key: 'zepto-distributed-systems-lead-bengaluru',
    title: 'Distributed Systems Lead',
    company: 'Zepto',
    location: 'Bengaluru, India',
    is_remote: true,
    salary_min: 3000000,
    salary_max: 4400000,
    category: 'backend',
    portal_type: 'lever',
    url: 'https://jobs.lever.co/zepto/419821',
    ingestion_method: 'fixture' as const,
    days_old: 2,
    jd_text: `About Zepto:
Zepto is India's fastest-growing quick-commerce company delivering groceries and daily essentials in 10 minutes flat through dark store networks.

About the Role:
Lead the core backend distributed systems that power inventory assignment, rider dispatch, and warehouse order processing.

Requirements:
• 5+ years experience building backend microservices with Go and PostgreSQL.
• Strong command of Docker, System Design, and resilient cloud architectures.
• Proven capability to optimize latency, database query execution plans, and memory allocation.

Compensation:
• ₹30.0L - ₹44.0L CTC + Zepto equity grant.`
  },
  {
    canonical_key: 'linear-senior-product-engineer-remote',
    title: 'Senior Product Engineer',
    company: 'Linear',
    location: 'Remote',
    is_remote: true,
    salary_min: 3400000,
    salary_max: 5000000,
    category: 'fullstack',
    portal_type: 'ashby',
    url: 'https://jobs.ashbyhq.com/linear/837192',
    ingestion_method: 'fixture' as const,
    days_old: 3,
    jd_text: `About Linear:
Linear is the issue tracking tool built for high-performance software teams. We build software that feels fast, intuitive, and meticulously crafted.

About the Role:
We are looking for a Senior Product Engineer to develop desktop and web sync platforms, keyboard-first navigation, and real-time collaboration engines.

Requirements:
• Exceptional fluency in TypeScript, React, Node.js, and PostgreSQL.
• Experience building optimistic local-first state synchronization engines.
• Deep appreciation for UI performance, micro-interactions, and pristine craft.

Compensation:
• ₹34.0L - ₹50.0L / $150,000 - $195,000 + Linear equity + remote setup fund.`
  },
  {
    canonical_key: 'supabase-platform-infrastructure-engineer-remote',
    title: 'Cloud Platform Engineer',
    company: 'Supabase',
    location: 'Remote',
    is_remote: true,
    salary_min: 3200000,
    salary_max: 4800000,
    category: 'backend',
    portal_type: 'lever',
    url: 'https://jobs.lever.co/supabase/301924',
    ingestion_method: 'fixture' as const,
    days_old: 4,
    jd_text: `About Supabase:
Supabase is an open source Firebase alternative, providing developers with dedicated PostgreSQL databases, real-time subscriptions, and auto-generated APIs.

About the Role:
Join the Platform Core team managing thousands of automated Postgres clusters across multi-cloud regions.

Requirements:
• Strong backend experience with PostgreSQL, Go, Docker, and TypeScript.
• Knowledge of connection pooling, high-availability replication, and Linux internals.
• Passion for open source software and community-led developer feedback.

Compensation:
• ₹32.0L - ₹48.0L / $140,000 - $185,000 + stock options.`
  },
  {
    canonical_key: 'figma-full-stack-systems-engineer-remote',
    title: 'Full Stack Systems Engineer',
    company: 'Figma',
    location: 'Remote',
    is_remote: true,
    salary_min: 3800000,
    salary_max: 5800000,
    category: 'fullstack',
    portal_type: 'greenhouse',
    url: 'https://boards.greenhouse.io/figma/jobs/748192',
    ingestion_method: 'fixture' as const,
    days_old: 3,
    jd_text: `About Figma:
Figma is the collaborative interface design platform where modern product teams build better products together.

About the Role:
Work on the collaborative multiplayer systems that synchronize millions of concurrent vector nodes in real time.

Requirements:
• Strong background in TypeScript, React, and System Design.
• Experience building high-performance browser rendering pipelines or complex state graphs.
• Familiarity with distributed systems and collaborative editing primitives.

Compensation:
• ₹38.0L - ₹58.0L / $165,000 - $220,000 + equity + full health benefits.`
  }
];

const globalForCurated = globalThis as unknown as {
  __curatedJobsInitialized__?: boolean;
};

async function ensureCuratedPoolJobs(): Promise<void> {
  // Fictional/sample listings are development-only and are never seeded into production.
  if (process.env.NODE_ENV === 'production') return;
  const now = Date.now();

  // One-time sample-listing seeding for local development only.
  if (!globalForCurated.__curatedJobsInitialized__) {
    for (const item of CURATED_SAMPLE_JOBS) {
      const postedAt = new Date(now - item.days_old * 86400000).toISOString();
      await jobPoolDb.upsertJob({
        canonical_key: item.canonical_key,
        title: item.title,
        company: item.company,
        location: item.location,
        is_remote: item.is_remote,
        salary_min: item.salary_min,
        salary_max: item.salary_max,
        category: item.category,
        portal_type: item.portal_type,
        url: item.url,
        jd_text: item.jd_text,
        posted_at: postedAt,
        ingestion_method: item.ingestion_method,
      });

    }
    globalForCurated.__curatedJobsInitialized__ = true;
  }

}

/**
 * GET /api/jobs?band=&min_score=&sort=fresh|score
 * Two-Stage On-Demand Matching over Centralized Job Pool
 * Stage 1: Vector similarity (top 100)
 * Stage 2: SQL / Relational filters
 * Stage 3: LLM Re-score for top 15 without fresh cache (<24h)
 * RUNTIME GUARD: Enforces ZERO TinyFish calls during matching.
 */
export async function GET(req: NextRequest) {
  // Activate Runtime Guard: throws error if TinyFish is invoked anywhere during matching
  setMatchingContext(true);

  try {
    const userId = await getAuthUserId(req);
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const band = searchParams.get('band');
    const minScore = searchParams.get('min_score') ? parseInt(searchParams.get('min_score')!, 10) : 0;
    const sort = searchParams.get('sort') || 'score'; // 'score' | 'fresh'
    const freshBoost = searchParams.get('fresh_boost') === 'true' || sort === 'fresh';
    const limit = searchParams.get('limit') ? parseInt(searchParams.get('limit')!, 10) : 20;
    const includeBlocked = searchParams.get('include_blocked') === 'true';
    const includeApplied = searchParams.get('include_applied') === 'true';

    // 1. Ensure curated sample listings exist in the centralized pool
    await ensureCuratedPoolJobs();

    // 2. Fetch User Context, Preferences, Pool Jobs, & User Applications concurrently
    const [rawProfile, rawPreferences, rawOpenJobs, userApps, parsedResume] = await Promise.all([
      onboardingDb.getProfile(userId),
      onboardingDb.getPreferences(userId),
      jobPoolDb.listOpenJobs(),
      submissionDb.listApplications(userId),
      getLatestParsedResume(userId),
    ]);

    const profile = rawProfile || {
      user_id: userId,
      full_name: '',
      target_roles: [],
      target_locations: [],
      resume_skills: [],
      remote_policy: null,
    };

    const preferences = rawPreferences || {
      user_id: userId,
      auto_apply_threshold: 80,
      min_salary: null,
      blocked_companies: [],
      mode: 'copilot',
    };

    const targetRoles = Array.isArray(profile.target_roles) ? profile.target_roles.filter(Boolean) : [];
    const resumeSkills = parsedResume?.skills || [];
    const blockedCompanies = (preferences.blocked_companies || []).map((c: string) => c.toLowerCase().trim());
    const minSalary = preferences.min_salary ? Number(preferences.min_salary) : null;
    const userSummary = [
      parsedResume?.summary || '',
      targetRoles.length ? `Target roles: ${targetRoles.join(', ')}` : '',
      resumeSkills.length ? `Resume skills: ${resumeSkills.join(', ')}` : '',
    ].filter(Boolean).join('\n');

    if (resumeSkills.length === 0) {
      return NextResponse.json({
        jobs: [],
        total: 0,
        pool_open_count: rawOpenJobs.length,
        profile_required: true,
        message: 'Upload a resume with extractable skills before requesting personalized job matches.',
      });
    }

    // 3. Fetch Open Jobs from Centralized Pool and place curated jobs at head
    let openJobs = (rawOpenJobs || []).filter(
      (job) => process.env.NODE_ENV !== 'production' || job.ingestion_method !== 'fixture'
    );
    const curatedCanonicalKeys = new Set(CURATED_SAMPLE_JOBS.map((j) => j.canonical_key));
    const curatedList = openJobs.filter((j) => curatedCanonicalKeys.has(j.canonical_key));
    const regularList = openJobs.filter((j) => !curatedCanonicalKeys.has(j.canonical_key));
    openJobs = [...curatedList, ...regularList];

    // If pool is sparse, populate initial pool batches
    if (openJobs.length < 15 && process.env.NODE_ENV !== 'production') {
      const fixtureBatches = [
        ...generateFixturePoolBatch('frontend engineer remote', 8),
        ...generateFixturePoolBatch('backend systems engineer', 8),
        ...generateFixturePoolBatch('fullstack engineer distributed', 8),
      ];

      for (const item of fixtureBatches) {
        await jobPoolDb.upsertJob({
          title: item.title,
          company: item.company,
          location: item.location,
          is_remote: item.is_remote,
          salary_min: item.salary_min,
          salary_max: item.salary_max,
          jd_text: item.jd_text,
          url: item.url,
          portal_type: item.portal_type,
          posted_at: item.posted_at,
        });
      }
      openJobs = await jobPoolDb.listOpenJobs();
    }

    // 4. Stage 1: Vector Cosine Similarity (Top 100 Open Jobs)
    const scoredPool: Array<{ job: PoolJob; vectorScore: number }> = [];
    const { getEmbedding, cosineSimilarity } = await import('@/lib/pinecone');

    // Pre-compute user embedding vector ONCE
    const userVector = await getEmbedding(userSummary);

    // Vector score open jobs in parallel (capped at top 50)
    const openCandidates = openJobs.filter((j) => j.status === 'open').slice(0, 50);
    const vectorScores = await Promise.all(
      openCandidates.map(async (job) => {
        const jobVector = await getEmbedding(job.jd_text);
        const sim = cosineSimilarity(userVector, jobVector);
        return { job, vectorScore: Math.round(sim * 100) };
      })
    );

    for (const item of vectorScores) {
      if (item) scoredPool.push(item);
    }

    scoredPool.sort((a, b) => b.vectorScore - a.vectorScore);
    const top100 = scoredPool.slice(0, 50);

    // 5. Stage 2: Relational Filtering (Preferences, Cooldowns, Already Applied)
    const blockedJobMap = new Map<string, string>();
    const appliedJobIds = new Set<string>();

    for (const app of userApps) {
      appliedJobIds.add(app.job_id);
      if (app.status === 'rejected' && app.reapply_after) {
        if (new Date(app.reapply_after).getTime() > Date.now()) {
          blockedJobMap.set(app.job_id, app.reapply_after);
        }
      }
    }

    const filteredStage2 = top100.filter(({ job }) => {
      // Drop blocked companies
      const isBlockedComp = blockedCompanies.some((b: string) => job.company.toLowerCase().includes(b));
      if (isBlockedComp) return false;

      // Filter min salary
      if (minSalary && job.salary_norm_max && job.salary_norm_max < minSalary) {
        return false;
      }

      // Filter remote policy
      if (((preferences as any)?.remote_policy === 'Remote' || (preferences as any)?.remote_preference === 'Remote') && !job.is_remote) {
        return false;
      }

      // Cooldown exclusion
      if (blockedJobMap.has(job.id) && !includeBlocked) {
        return false;
      }

      // Already applied exclusion
      if (appliedJobIds.has(job.id) && !includeApplied) {
        return false;
      }

      return true;
    });

    // 6. Stage 3: LLM Re-score for Top 20 without Fresh Cache (<24h)
    // Prioritize curated/top candidate jobs at the head of Stage 3
    const curatedKeys = new Set(CURATED_SAMPLE_JOBS.map((j) => j.canonical_key));
    const prioritizedStage2 = [
      ...filteredStage2.filter((i) => curatedKeys.has(i.job.canonical_key)),
      ...filteredStage2.filter((i) => !curatedKeys.has(i.job.canonical_key)),
    ];

    const now = Date.now();
    const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;
    const finalEvaluated: Array<{ job: PoolJob; score: number; band: 'auto' | 'gap' | 'stretch'; matched_skills: string[]; missing_skills: string[]; reasons: string[]; explainability: string }> = [];

    const candidateContext = {
      userId,
      targetRoles,
      resumeSkills,
      summary: userSummary,
      autoApplyThreshold: preferences.auto_apply_threshold ?? 80,
    };

    const topToEvaluate = prioritizedStage2.slice(0, Math.max(limit, 20));
    const cachedBatchMap = await jobPoolDb.getJobMatchesCacheBatch(
      userId,
      topToEvaluate.map((t) => t.job.id)
    );

    // Concurrent evaluation across top candidate jobs
    await Promise.all(
      topToEvaluate.map(async ({ job, vectorScore }) => {
        const cached = cachedBatchMap.get(job.id);
        const jobContext = {
          id: job.id,
          title: job.title,
          company: job.company,
          location: job.location,
          jd_text: job.jd_text,
        };
        const expectedFingerprint = createMatchFingerprint(jobContext, candidateContext);
        const isFreshCache = cached
          && cached.scoring_version === MATCH_SCORING_VERSION
          && cached.candidate_fingerprint === expectedFingerprint
          && now - new Date(cached.computed_at).getTime() < TWENTY_FOUR_HOURS_MS;

        if (isFreshCache && cached) {
          finalEvaluated.push({
            job,
            score: cached.score,
            band: cached.band,
            matched_skills: cached.matched_skills || [],
            missing_skills: cached.missing_skills || [],
            reasons: cached.reasons || [],
            explainability: `${cached.score}% match - ${(cached.matched_skills || []).slice(0, 2).join('/')}`,
          });
        } else {
          const match = await evaluateJobMatch(jobContext, candidateContext, { fast: true });

          jobPoolDb.saveJobMatchCache({
            user_id: userId,
            job_id: job.id,
            score: match.score,
            band: match.band,
            matched_skills: match.matched_skills,
            missing_skills: match.missing_skills,
            reasons: match.reasons,
            scoring_version: MATCH_SCORING_VERSION,
            candidate_fingerprint: expectedFingerprint,
            computed_at: new Date().toISOString(),
          }).catch(() => {});

          finalEvaluated.push({
            job,
            score: match.score,
            band: match.band,
            matched_skills: match.matched_skills,
            missing_skills: match.missing_skills,
            reasons: match.reasons,
            explainability: match.explainability,
          });
        }
      })
    );

    // Freshness affects ordering only; it never inflates the candidate match score.
    let processedResults = finalEvaluated.map((item) => {
      const postedTime = Date.parse(item.job.posted_at || '');
      const hasPostedTime = Number.isFinite(postedTime) && postedTime <= now;
      const hoursOld = hasPostedTime ? Math.max(0, Math.round((now - postedTime) / 3600000)) : null;
      let freshness: 'fresh' | 'recent' | 'stale' | 'unknown' = 'unknown';
      if (hoursOld !== null && hoursOld <= 48) freshness = 'fresh';
      else if (hoursOld !== null && hoursOld > 21 * 24) freshness = 'stale';
      else if (hoursOld !== null) freshness = 'recent';

      const postAgeStr = hoursOld === null
        ? 'date unavailable'
        : hoursOld < 24 ? `${hoursOld}h ago` : `${Math.round(hoursOld / 24)}d ago`;

      return {
        ...item,
        effectiveScore: item.score,
        freshness,
        postAgeStr,
      };
    });

    // Filters
    if (minScore > 0) {
      processedResults = processedResults.filter((r) => r.effectiveScore >= minScore);
    }
    if (band && ['auto', 'gap', 'stretch'].includes(band)) {
      processedResults = processedResults.filter((r) => r.band === band);
    }

    // Freshness preference only changes ordering, never the displayed match percentage.
    if (freshBoost) {
      processedResults.sort((a, b) => {
        const aPosted = Date.parse(a.job.posted_at || '');
        const bPosted = Date.parse(b.job.posted_at || '');
        const aValid = Number.isFinite(aPosted) && aPosted <= now;
        const bValid = Number.isFinite(bPosted) && bPosted <= now;
        if (aValid !== bValid) return aValid ? -1 : 1;
        if (aValid && bValid && aPosted !== bPosted) return bPosted - aPosted;
        return b.effectiveScore - a.effectiveScore;
      });
    } else {
      processedResults.sort((a, b) => b.effectiveScore - a.effectiveScore);
    }

    // 8. Join with Company Profiles (batch lookup)
    const targetSlice = processedResults.slice(0, limit);
    const targetCompanies = Array.from(new Set(targetSlice.map((i) => i.job.company)));
    const companyProfilesMap = await jobPoolDb.getCompanyProfilesBatch(targetCompanies);

    const enrichedResults: EnrichedJobMatch[] = targetSlice.map((item) => {
      const companyProfile = companyProfilesMap.get(item.job.company.toLowerCase().trim()) || null;
      const isBlocked = blockedJobMap.has(item.job.id);

      return {
        id: item.job.id,
        title: item.job.title,
        company: item.job.company,
        location: item.job.location,
        is_remote: item.job.is_remote,
        category: item.job.category,
        salary_min: item.job.salary_min,
        salary_max: item.job.salary_max,
        salary_norm_min: item.job.salary_norm_min,
        salary_norm_max: item.job.salary_norm_max,
        portal_type: item.job.portal_type,
        posted_at: item.job.posted_at,
        posted_age: item.postAgeStr,
        freshness_badge: item.freshness,
        score: item.effectiveScore,
        band: item.band,
        matched_skills: item.matched_skills,
        missing_skills: item.missing_skills,
        reasons: item.reasons,
        ghost_flag: Boolean(item.job.ghost_flag),
        source_urls: item.job.source_urls || [item.job.url],
        company_profile: companyProfile,
        is_blocked: isBlocked,
        reapply_after: isBlocked ? blockedJobMap.get(item.job.id) : null,
        jd_text: item.job.jd_text,
        url: item.job.url,
        ingestion_method: item.job.ingestion_method || 'unknown',
      };
    });

    // Market context is based only on observed pool data; unavailable metrics stay null/empty.
    const marketContext = await jobPoolDb.getMarketContext('general');
    const safeMarketStats = {
      median_salary: marketContext.medianSalary === null
        ? null
        : `₹${(marketContext.medianSalary / 100000).toFixed(1)}L / yr`,
      trend: marketContext.weeklyPostingsTrend,
      hot_skills: marketContext.hotSkills,
      sample_size: marketContext.openJobsCount,
      includes_fixtures: marketContext.includesFixtures,
    };

    return NextResponse.json({
      jobs: enrichedResults,
      total: enrichedResults.length,
      pool_open_count: openJobs.length,
      fresh_boost_active: freshBoost,
      market_stats: safeMarketStats,
    });
  } catch (error: any) {
    if (isAuthenticationError(error)) {
      return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
    }
    console.error('Two-stage matching error:', error);
    return NextResponse.json(
      { error: error?.message || 'Matching failed' },
      { status: 500 }
    );
  } finally {
    // Reset Matching Context
    setMatchingContext(false);
  }
}
