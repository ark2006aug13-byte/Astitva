import { NextRequest, NextResponse } from 'next/server';
import { getAuthUserId } from '@/lib/auth-user';
import { submissionDb } from '@/lib/submission-db';
import { jobPoolDb } from '@/lib/job-pool-db';
import { supabaseAdmin } from '@/lib/supabase-admin';

export const dynamic = 'force-dynamic';

/**
 * GET /api/approvals
 * Returns pending approval requests for the user, joined with application & job context.
 */
export async function GET(req: NextRequest) {
  try {
    const userId = await getAuthUserId(req);
    const requests = await submissionDb.listPendingApprovals(userId);

    const enriched = await Promise.all(
      requests.map(async (req) => {
        const app = await submissionDb.getApplicationById(req.application_id, userId);
        let job = null;
        if (app) {
          const jobRecord = await jobPoolDb.getJobById(app.job_id);
          let matchScore: number | null = null;
          let matchBand: string | null = null;
          try {
            const { data: matchRow, error } = await supabaseAdmin
              .from('job_matches')
              .select('score, band')
              .eq('job_id', app.job_id)
              .eq('user_id', userId)
              .maybeSingle();
            if (!error && typeof matchRow?.score === 'number') {
              matchScore = matchRow.score;
              matchBand = typeof matchRow.band === 'string' ? matchRow.band : null;
            }
          } catch {
            // Try the server-side per-user cache below.
          }
          if (matchScore === null) {
            const globalForScout = globalThis as any;
            const memoryMatch = globalForScout.__scoutMatches__?.get(`${app.job_id}_${userId}`);
            if (typeof memoryMatch?.score === 'number') {
              matchScore = memoryMatch.score;
              matchBand = typeof memoryMatch.band === 'string' ? memoryMatch.band : null;
            }
          }
          if (jobRecord) {
            job = {
              title: jobRecord.title,
              company: jobRecord.company,
              location: jobRecord.location || null,
              score: matchScore,
              band: matchBand,
            };
          }
        }

        const version = app?.version_id ? await submissionDb.getResumeVersion(app.version_id, userId) : null;

        return {
          ...req,
          application: app,
          job,
          version,
        };
      })
    );

    return NextResponse.json({ ok: true, approvals: enriched });
  } catch (error: any) {
    console.error('List approvals error:', error);
    return NextResponse.json(
      { ok: false, error: error?.message || 'Failed to list approvals' },
      { status: 500 }
    );
  }
}
