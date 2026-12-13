import { NextRequest, NextResponse } from 'next/server';
import { getAuthUserId, isAuthenticationError } from '@/lib/auth-user';
import { onboardingDb, type ProfileRecord } from '@/lib/onboarding-db';

const answerFields = [
  'about_yourself',
  'why_leaving',
  'why_this_role',
  'challenging_project',
  'salary_statement',
] as const;

type AnswerField = (typeof answerFields)[number];

export async function POST(req: NextRequest) {
  try {
    const userId = await getAuthUserId(req);
    const body = await req.json().catch(() => ({}));
    const fieldRequested = body.field;

    if (fieldRequested !== undefined && (typeof fieldRequested !== 'string' || !answerFields.includes(fieldRequested as AnswerField))) {
      return NextResponse.json({ success: false, error: 'Unknown screening-answer field.' }, { status: 400 });
    }

    const profile: Partial<ProfileRecord> = (await onboardingDb.getProfile(userId)) || {};
    const role = profile.current_title?.trim() || '[add your current or target role]';
    const experience = typeof profile.years_experience === 'number' && Number.isFinite(profile.years_experience)
      ? `${profile.years_experience} years (confirm this is accurate)`
      : '[add years of experience only if known]';

    // These are prompts, not AI-generated personal claims. Unknown facts stay
    // as explicit placeholders for the candidate to complete or remove.
    const answerTemplates: Record<AnswerField, string> = {
      about_yourself: `Current role: ${role}\nExperience: ${experience}\nResume-backed strengths: [add two or three skills or accomplishments from your resume]\nMotivation: [add what you want the employer to know about you]`,
      why_leaving: '[Add your actual reason for seeking a change. Keep details private if you prefer; do not use a reason that is not true for you.]',
      why_this_role: '[Name a specific responsibility or requirement from the job listing, then explain how your own experience relates.]',
      challenging_project: 'Situation: [describe a real project and its context]\nAction: [describe your own contribution]\nResult: [include a verified outcome or metric only if you know it]',
      salary_statement: 'Target compensation: [enter your chosen amount or range and currency]\nFlexibility: [include only if this accurately reflects your position]',
    };

    const answers: Partial<Record<AnswerField, string>> = fieldRequested
      ? { [fieldRequested as AnswerField]: answerTemplates[fieldRequested as AnswerField] }
      : answerTemplates;

    await onboardingDb.upsertScreeningAnswers(userId, {
      ...answers,
      ai_drafted: false,
    });

    return NextResponse.json({
      success: true,
      answers,
      draft_type: 'editable_template',
      ai_drafted: false,
    });
  } catch (error: unknown) {
    if (isAuthenticationError(error)) {
      return NextResponse.json({ success: false, error: 'Authentication required.' }, { status: 401 });
    }
    console.error('[POST /api/ai/draft-answers] Error:', error);
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'Draft outline generation failed' },
      { status: 500 }
    );
  }
}
