import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getAuthUserId, isAuthenticationError } from '@/lib/auth-user';
import { getEnvStatus } from '@/lib/env';
import { jobPoolDb } from '@/lib/job-pool-db';
import { postApplyDb } from '@/lib/post-apply-db';

export const dynamic = 'force-dynamic';

const healthResponseSchema = z.object({
  keys: z.object({
    tinyfish: z.boolean(),
    llm: z.boolean(),
    resend: z.boolean(),
    gmail: z.boolean(),
  }),
  mode: z.enum(['live', 'fixtures', 'unknown']),
  last_ingestion: z
    .object({
      started_at: z.string(),
      status: z.string(),
      method: z.string().nullable(),
      tinyfish_calls: z.number(),
      jobs_found: z.number(),
      jobs_new: z.number(),
      error: z.string().nullable(),
    })
    .nullable(),
  pool: z.object({
    open_jobs: z.number(),
    companies: z.number(),
    stale_jobs: z.number(),
  }),
  last_research_method: z.enum(['tinyfish_live', 'mock_fixture']).nullable(),
});

type HealthResponse = z.infer<typeof healthResponseSchema>;

export async function GET(req: NextRequest) {
  try {
    await getAuthUserId(req);

    const keys = getEnvStatus();
    const lastIngestion = await jobPoolDb.getLastIngestionRun();
    const pool = await jobPoolDb.getPoolCounts();
    const recordedResearchMethod = await postApplyDb.getLastResearchMethod();

    const lastIngestionFormatted = lastIngestion
      ? {
          started_at: lastIngestion.started_at,
          status: lastIngestion.status,
          method: lastIngestion.method || null,
          tinyfish_calls: lastIngestion.tinyfish_calls || 0,
          jobs_found: lastIngestion.jobs_found || 0,
          jobs_new: lastIngestion.jobs_new || 0,
          error: lastIngestion.error || null,
        }
      : null;

    // A configured key is not evidence of a request. Report only a recorded run
    // that actually made a TinyFish call; otherwise keep the source unknown.
    const mode: HealthResponse['mode'] =
      lastIngestionFormatted?.method === 'tinyfish_live' &&
      ['completed', 'partial'].includes(lastIngestionFormatted.status) &&
      lastIngestionFormatted.tinyfish_calls > 0
        ? 'live'
        : lastIngestionFormatted?.method === 'fixture' &&
            ['completed', 'partial'].includes(lastIngestionFormatted.status)
          ? 'fixtures'
          : 'unknown';

    // Live research is not configured in this environment. Ignore legacy rows
    // that may have inferred live provenance from key presence alone.
    const lastResearchMethod = recordedResearchMethod === 'mock_fixture'
      ? 'mock_fixture'
      : null;

    const payload: HealthResponse = {
      keys,
      mode,
      last_ingestion: lastIngestionFormatted,
      pool,
      last_research_method: lastResearchMethod,
    };
    const validated = healthResponseSchema.parse(payload);

    return NextResponse.json(validated, {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch (error: unknown) {
    if (isAuthenticationError(error)) {
      return NextResponse.json({ ok: false, error: 'Authentication required.' }, { status: 401 });
    }

    const errMessage = error instanceof Error ? error.message : 'Unknown health check failure';
    console.error('[Health Check Error]:', errMessage);

    const safeFallback: HealthResponse = {
      keys: getEnvStatus(),
      mode: 'unknown',
      last_ingestion: null,
      pool: { open_jobs: 0, companies: 0, stale_jobs: 0 },
      last_research_method: null,
    };

    return NextResponse.json(safeFallback, {
      status: 200,
      headers: { 'Cache-Control': 'private, no-store' },
    });
  }
}
