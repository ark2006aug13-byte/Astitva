import { NextRequest, NextResponse } from 'next/server';
import { getAuthUserId, isAuthenticationError } from '@/lib/auth-user';
import { postApplyDb } from '@/lib/post-apply-db';

export const dynamic = 'force-dynamic';

/** Return only recorded, dated interviews for the authenticated user. */
export async function GET(req: NextRequest) {
  try {
    const userId = await getAuthUserId(req);
    const storedInterviews = await postApplyDb.listInterviews(userId);
    const now = Date.now();

    const interviews = storedInterviews
      .map((interview) => ({
        interview,
        scheduledTime: Date.parse(interview.scheduled_at || ''),
      }))
      .filter(({ scheduledTime }) => Number.isFinite(scheduledTime) && scheduledTime >= now)
      .map(async ({ interview, scheduledTime }) => {
        const readiness = await postApplyDb.getInterviewReadiness(interview.id);
        const daysUntil = Math.ceil((scheduledTime - now) / 86400000);
        const countdownChip = daysUntil === 0
          ? 'Today'
          : daysUntil === 1
            ? 'Tomorrow'
            : `In ${daysUntil} days`;

        return {
          ...interview,
          days_until: daysUntil,
          countdown_chip: countdownChip,
          readiness,
        };
      });

    const enriched = await Promise.all(interviews);
    return NextResponse.json({ ok: true, count: enriched.length, interviews: enriched });
  } catch (error: any) {
    if (isAuthenticationError(error)) {
      return NextResponse.json({ ok: false, error: 'Authentication required.' }, { status: 401 });
    }
    console.error('List interviews error:', error);
    return NextResponse.json(
      { ok: false, error: error?.message || 'Failed to list interviews' },
      { status: 500 }
    );
  }
}
