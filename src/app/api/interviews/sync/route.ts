import { NextRequest, NextResponse } from 'next/server';
import { getAuthUserId, isAuthenticationError } from '@/lib/auth-user';
import { runSentinelEmailSync } from '@/lib/sentinel-agent';

export const dynamic = 'force-dynamic';

/**
 * POST /api/interviews/sync
 * In development, loads explicitly labeled sample interview records. No email provider is connected.
 */
export async function POST(req: NextRequest) {
  try {
    const userId = await getAuthUserId(req);
    const result = await runSentinelEmailSync(userId);
    const message = result.skipped === 'email_provider_not_configured'
      ? 'No email provider is connected. No inbox was read or processed.'
      : result.skipped === 'sync_in_progress'
        ? 'Sync skipped: another sync is in progress.'
        : result.source === 'development_fixture'
          ? 'Sample interview records loaded; no real inbox was read.'
          : 'Provided email messages were processed.';

    return NextResponse.json({ ...result, message });
  } catch (error: any) {
    if (isAuthenticationError(error)) {
      return NextResponse.json({ ok: false, error: 'Authentication required.' }, { status: 401 });
    }
    console.error('Sentinel sync error:', error);
    return NextResponse.json(
      { ok: false, error: error?.message || 'Failed to sync emails. No email provider was contacted.' },
      { status: 500 }
    );
  }
}
