import 'server-only';

import { onboardingDb } from '@/lib/onboarding-db';
import { hasSupabaseServiceRole, supabaseAdmin } from '@/lib/supabase-admin';
import type { ParsedEducation, ParsedExperience, ParsedResume } from '@/lib/resume-parsing-core';

export { extractRawTextFromBuffer, parseResumeWithLLM } from '@/lib/resume-parsing-core';
export type { ParsedEducation, ParsedExperience, ParsedResume } from '@/lib/resume-parsing-core';

const PARSER_VERSION = 'source-grounded-v1';
const globalForParsedResumes = globalThis as unknown as {
  __parsedResumeMemory__?: Map<string, ParsedResume>;
};
const parsedResumeMemory = globalForParsedResumes.__parsedResumeMemory__ ?? new Map<string, ParsedResume>();
globalForParsedResumes.__parsedResumeMemory__ = parsedResumeMemory;

async function recordAuditLog(payload: { userId: string; action: string; details: Record<string, unknown> }) {
  if (!hasSupabaseServiceRole) return;
  try {
    const { error } = await supabaseAdmin.from('audit_logs').insert({
      user_id: payload.userId,
      action: payload.action,
      details: payload.details,
      created_at: new Date().toISOString(),
    });
    if (error) console.warn('Resume audit log was not persisted:', error.message);
  } catch (error) {
    console.warn('Resume audit log insert fallback:', error);
  }
}

function normalizeStoredParsedResume(value: unknown): ParsedResume | null {
  if (!value || typeof value !== 'object') return null;
  const parsed = value as Record<string, unknown>;
  const skills = Array.isArray(parsed.skills)
    ? parsed.skills.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    : [];
  const experience: ParsedExperience[] = Array.isArray(parsed.experience)
    ? parsed.experience.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
        .map((item) => ({
          title: typeof item.title === 'string' ? item.title : '',
          company: typeof item.company === 'string' ? item.company : '',
          start: typeof item.start === 'string' ? item.start : '',
          end: typeof item.end === 'string' ? item.end : '',
          points: Array.isArray(item.points) ? item.points.filter((point): point is string => typeof point === 'string') : [],
        }))
    : [];
  const education: ParsedEducation[] = Array.isArray(parsed.education)
    ? parsed.education.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
        .map((item) => ({
          ...(typeof item.degree === 'string' ? { degree: item.degree } : {}),
          ...(typeof item.school === 'string' ? { school: item.school } : {}),
          ...(typeof item.year === 'string' ? { year: item.year } : {}),
        }))
    : [];
  const years = Number(parsed.years_experience);

  return {
    summary: typeof parsed.summary === 'string' ? parsed.summary : '',
    skills,
    experience,
    education,
    years_experience: Number.isFinite(years) && years >= 0 && years <= 50 ? years : 0,
  };
}

/** Return the latest resume parsed by the source-grounded parser only. */
export async function getLatestParsedResume(userId: string): Promise<ParsedResume | null> {
  if (hasSupabaseServiceRole) {
    const { data, error } = await supabaseAdmin
      .from('resumes')
      .select('parsed_json')
      .eq('user_id', userId)
      .eq('parser_version', PARSER_VERSION)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw new Error(`Could not load parsed resume: ${error.message}`);

    const parsed = normalizeStoredParsedResume(data?.parsed_json);
    if (parsed) {
      parsedResumeMemory.set(userId, parsed);
      return parsed;
    }
  }

  return parsedResumeMemory.get(userId) || null;
}

/**
 * Persist only the structured fields needed for matching. The uploaded file and
 * extracted full text are deliberately not retained.
 */
export async function persistParsedResume(
  userId: string,
  parsed: ParsedResume,
  fileName: string
) {
  const safeFileName = fileName
    .split(/[\\/]/)
    .pop()
    ?.replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, 180) || 'resume';

  if (hasSupabaseServiceRole) {
    const { error } = await supabaseAdmin.from('resumes').insert({
      user_id: userId,
      resume_url: null,
      parsed_json: parsed,
      parser_version: PARSER_VERSION,
      created_at: new Date().toISOString(),
    });
    if (error) throw new Error(`Parsed resume could not be saved: ${error.message}`);
  }

  parsedResumeMemory.set(userId, parsed);
  await onboardingDb.upsertProfile(userId, {
    resume_url: null,
    resume_file_name: safeFileName,
    resume_skills: parsed.skills,
    years_experience: parsed.years_experience,
  });

  await recordAuditLog({
    userId,
    action: 'parse_resume',
    details: {
      skills_count: parsed.skills.length,
      experience_count: parsed.experience.length,
      years_experience: parsed.years_experience,
    },
  });
}

/** Remove all structured resume rows and the current process's cached copy. */
export async function deleteParsedResumes(userId: string): Promise<void> {
  parsedResumeMemory.delete(userId);
  if (!hasSupabaseServiceRole) return;

  const { error } = await supabaseAdmin.from('resumes').delete().eq('user_id', userId);
  if (error) throw new Error(`Could not delete stored resume data: ${error.message}`);
}
