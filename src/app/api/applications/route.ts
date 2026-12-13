import { NextRequest, NextResponse } from 'next/server';
import { getAuthUserId } from '@/lib/auth-user';
import { submissionDb } from '@/lib/submission-db';
import { jobPoolDb } from '@/lib/job-pool-db';
import { supabaseAdmin } from '@/lib/supabase-admin';

export const dynamic = 'force-dynamic';

/**
 * GET /api/applications
 * Returns all applications for current user, joined with job details and latest events.
 */
export async function GET(req: NextRequest) {
  try {
    const userId = await getAuthUserId(req);
    const apps = await submissionDb.listApplications(userId);

    // Enrich with job info and follow-ups
    const enriched = await Promise.all(
      apps.map(async (app) => {
        const jobRecord = await jobPoolDb.getJobById(app.job_id);
        let matchScore: number | null = null;
        try {
          const { data: matchRow, error } = await supabaseAdmin
            .from('job_matches')
            .select('score')
            .eq('job_id', app.job_id)
            .eq('user_id', userId)
            .maybeSingle();
          if (!error && typeof matchRow?.score === 'number') matchScore = matchRow.score;
        } catch {
          // Try the server-side per-user cache below.
        }
        if (matchScore === null) {
          const globalForScout = globalThis as any;
          const memoryMatch = globalForScout.__scoutMatches__?.get(`${app.job_id}_${userId}`);
          if (typeof memoryMatch?.score === 'number') matchScore = memoryMatch.score;
        }
        const job = jobRecord
          ? {
              title: jobRecord.title,
              company: jobRecord.company,
              location: jobRecord.location || null,
              score: matchScore,
            }
          : null;

        const events = await submissionDb.getApplicationEvents(app.id);
        const followUp = await submissionDb.getFollowUpForApplication(app.id);

        return {
          ...app,
          job,
          events,
          follow_up: followUp,
        };
      })
    );

    return NextResponse.json({ ok: true, applications: enriched });
  } catch (error: any) {
    console.error('List applications error:', error);
    return NextResponse.json(
      { ok: false, error: error?.message || 'Failed to list applications' },
      { status: 500 }
    );
  }
}
