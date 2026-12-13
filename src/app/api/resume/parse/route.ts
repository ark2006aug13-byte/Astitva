import { NextRequest, NextResponse } from 'next/server';
import { getAuthUserId, isAuthenticationError } from '@/lib/auth-user';
import { hasSupabaseServiceRole } from '@/lib/supabase-admin';
import {
  extractRawTextFromBuffer,
  parseResumeWithLLM,
  persistParsedResume,
} from '@/lib/resume-intelligence';
import { MAX_FILE_SIZE_BYTES } from '@/lib/security/file-validator';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  let userId: string;
  try {
    userId = await getAuthUserId(req);
  } catch (error) {
    if (isAuthenticationError(error)) {
      return NextResponse.json({ success: false, error: 'Sign in before parsing a resume.' }, { status: 401 });
    }
    throw error;
  }

  if (!hasSupabaseServiceRole && process.env.NODE_ENV === 'production') {
    return NextResponse.json(
      { success: false, error: 'Resume storage is not configured. Add the server-side Supabase service-role key.' },
      { status: 503 }
    );
  }

  try {
    const contentType = req.headers.get('content-type') || '';
    let rawText = '';
    let fileName = 'resume';

    if (contentType.includes('multipart/form-data')) {
      const formData = await req.formData();
      const file = formData.get('file');
      if (!file || typeof file === 'string' || typeof file.arrayBuffer !== 'function') {
        return NextResponse.json({ success: false, error: 'Choose a PDF or DOCX resume to parse.' }, { status: 400 });
      }
      if (file.size > MAX_FILE_SIZE_BYTES) {
        return NextResponse.json({ success: false, error: 'Resume must be 5 MB or smaller.' }, { status: 413 });
      }
      fileName = file.name.slice(0, 180);
      rawText = await extractRawTextFromBuffer(Buffer.from(await file.arrayBuffer()), file.name, file.type);
    } else {
      const body = await req.json().catch(() => ({}));
      if (typeof body.text !== 'string' || body.text.trim().length < 100) {
        return NextResponse.json(
          { success: false, error: 'Provide extracted resume text or upload a PDF/DOCX. No sample resume is used.' },
          { status: 400 }
        );
      }
      if (body.text.length > 20_000) {
        return NextResponse.json({ success: false, error: 'Resume text exceeds the 20,000 character limit.' }, { status: 413 });
      }
      fileName = typeof body.file_name === 'string' ? body.file_name.slice(0, 180) : 'resume';
      rawText = body.text.trim();
    }

    const { parsed, method, modelUsed } = await parseResumeWithLLM(rawText);
    await persistParsedResume(userId, parsed, fileName);

    return NextResponse.json({
      success: true,
      file_name: fileName,
      skills: parsed.skills,
      parsed_json: parsed,
      original_file_retained: false,
      method,
      model_used: modelUsed,
    });
  } catch (error: unknown) {
    console.error('[POST /api/resume/parse] Error:', error);
    const message = error instanceof Error ? error.message : 'Resume parse failed.';
    const invalidResume = /resume|pdf|docx|file type|signature|extractable text/i.test(message);
    return NextResponse.json(
      { success: false, error: message },
      { status: invalidResume ? 400 : 500 }
    );
  }
}
