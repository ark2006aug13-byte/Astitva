import { NextRequest, NextResponse } from 'next/server';
import { getAuthUserId, isAuthenticationError } from '@/lib/auth-user';
import { submissionDb } from '@/lib/submission-db';
import { hasSupabaseServiceRole, supabaseAdmin } from '@/lib/supabase-admin';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const userId = await getAuthUserId(req);
    const { id: applicationId } = await params;
    const application = await submissionDb.getApplicationById(applicationId, userId);

    const legacyDemoToken = typeof application?.confirmation_id === 'string' && application.confirmation_id.startsWith('DEMO-')
      ? application.confirmation_id
      : null;
    const demoToken = typeof application?.form_data_json?.demo_token === 'string'
      ? application.form_data_json.demo_token
      : legacyDemoToken;
    if (!application || application.status !== 'demo_completed' || !demoToken || !/^DEMO-\d{6}$/.test(demoToken) || !application.proof_url?.startsWith('/api/applications/')) {
      return NextResponse.json({ ok: false, error: 'Local activity record not found.' }, { status: 404 });
    }
    if (!hasSupabaseServiceRole) {
      return NextResponse.json({ ok: false, error: 'Private proof storage is not configured.' }, { status: 503 });
    }

    const objectPath = `${userId}/${demoToken}_proof.svg`;
    const { data, error } = await supabaseAdmin.storage
      .from('proofs')
      .createSignedUrl(objectPath, 60);

    if (error || !data?.signedUrl) {
      return NextResponse.json({ ok: false, error: 'Proof is unavailable.' }, { status: 404 });
    }

    return NextResponse.redirect(data.signedUrl, {
      headers: {
        'Cache-Control': 'private, no-store, max-age=0',
        'Referrer-Policy': 'no-referrer',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    if (isAuthenticationError(error)) {
      return NextResponse.json({ ok: false, error: 'Authentication required.' }, { status: 401 });
    }
    console.error('[GET /api/applications/:id/proof] Error:', error);
    return NextResponse.json({ ok: false, error: 'Could not retrieve proof.' }, { status: 500 });
  }
}
