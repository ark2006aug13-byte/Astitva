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
      return NextResponse.json({ success: false, error: 'Sign in before uploading a resume.' }, { status: 401 });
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
    const formData = await req.formData();
    const file = formData.get('file');

    if (!file || typeof file === 'string' || typeof file.arrayBuffer !== 'function') {
      return NextResponse.json({ success: false, error: 'Choose a PDF or DOCX resume to upload.' }, { status: 400 });
    }
    if (file.size === 0) {
      return NextResponse.json({ success: false, error: 'The selected file is empty.' }, { status: 400 });
    }
    if (file.size > MAX_FILE_SIZE_BYTES) {
      return NextResponse.json({ success: false, error: 'Resume must be 5 MB or smaller.' }, { status: 413 });
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    let extractedText: string;
    try {
      extractedText = await extractRawTextFromBuffer(buffer, file.name, file.type);
    } catch (error) {
      return NextResponse.json(
        { success: false, error: error instanceof Error ? error.message : 'Could not read the resume.' },
        { status: 400 }
      );
    }

    const { parsed, method, modelUsed } = await parseResumeWithLLM(extractedText);
    await persistParsedResume(userId, parsed, file.name.slice(0, 180));

    return NextResponse.json({
      success: true,
      resume_url: null,
      original_file_retained: false,
      file_name: file.name.slice(0, 180),
      size: file.size,
      parsed_json: parsed,
      skills: parsed.skills,
      confidence_badge: `Extracted ${parsed.skills.length} skills and ${parsed.experience.length} experience entries`,
      method,
      model_used: modelUsed,
      persistence_mode: hasSupabaseServiceRole ? 'supabase' : 'development-memory',
      privacy_note: 'The original file and extracted full text are not retained. Structured resume fields are saved to your profile.',
    });
  } catch (error: unknown) {
    console.error('[POST /api/resume/upload] Error:', error);
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Resume processing failed.' },
      { status: 500 }
    );
  }
}
