/**
 * Deterministic, source-grounded candidate/job matching.
 * Scores use only parsed resume skills and explicit target roles; no canned
 * candidate values, LLM-invented skills, minimum score floors, or fixture score defaults.
 */

import { createHash } from 'node:crypto';
import { TECH_VOCABULARY } from '@/lib/tailor-agent';

export const MATCH_SCORING_VERSION = 'source-grounded-match-v2';

export interface MatchResult {
  score: number; // 0-100 weighted overlap, not a probability of getting hired
  matched_skills: string[];
  missing_skills: string[];
  reasons: string[];
  band: 'auto' | 'gap' | 'stretch';
  explainability: string;
  ats_score?: number;
  ats_breakdown?: {
    keyword_coverage: number;
    skill_coverage: number;
    final_score: number;
  };
  raw_analysis?: Record<string, unknown>;
  evaluated_at?: number;
}

export interface CandidateContext {
  userId: string;
  fullName?: string;
  targetRoles: string[];
  resumeSkills: string[];
  summary?: string;
  autoApplyThreshold: number;
}

export interface JobToMatch {
  id?: string;
  title: string;
  company: string;
  location: string;
  jd_text: string;
}

function normalizePhrase(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9+#.]+/g, ' ').replace(/\s+/g, ' ').trim();
}

export function createMatchFingerprint(job: JobToMatch, candidate: CandidateContext): string {
  const payload = {
    version: MATCH_SCORING_VERSION,
    jobId: job.id || null,
    title: normalizePhrase(job.title),
    description: normalizePhrase(job.jd_text || ''),
    skills: candidate.resumeSkills.map(normalizePhrase).filter(Boolean).sort(),
    targetRoles: candidate.targetRoles.map(normalizePhrase).filter(Boolean).sort(),
    threshold: candidate.autoApplyThreshold,
  };
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

function containsWholePhrase(text: string, phrase: string): boolean {
  const normalizedPhrase = normalizePhrase(phrase);
  if (!normalizedPhrase) return false;
  return (` ${normalizePhrase(text)} `).includes(` ${normalizedPhrase} `);
}

function roleOverlap(targetRole: string, jobTitle: string): number {
  const ignored = new Set(['senior', 'staff', 'principal', 'lead', 'junior', 'mid', 'level']);
  const targetWords = new Set(
    normalizePhrase(targetRole).split(' ').filter((word) => word.length > 2 && !ignored.has(word))
  );
  const jobWords = new Set(
    normalizePhrase(jobTitle).split(' ').filter((word) => word.length > 2 && !ignored.has(word))
  );
  if (targetWords.size === 0 || jobWords.size === 0) return 0;
  const sharedWords = [...targetWords].filter((word) => jobWords.has(word)).length;
  return sharedWords / Math.max(targetWords.size, jobWords.size);
}

function displaySkill(skill: string): string {
  const labels: Record<string, string> = {
    'c++': 'C++',
    'c#': 'C#',
    'ci/cd': 'CI/CD',
    'css': 'CSS',
    'gcp': 'GCP',
    'grpc': 'gRPC',
    'html': 'HTML',
    'javascript': 'JavaScript',
    'next.js': 'Next.js',
    'node.js': 'Node.js',
    'postgresql': 'PostgreSQL',
    'react': 'React',
    'rest': 'REST',
    'sql': 'SQL',
    'typescript': 'TypeScript',
  };
  return labels[skill] || skill.replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
}

/**
 * Computes a transparent overlap score using only facts provided by the
 * source-grounded parsed resume, saved target roles, and the job description.
 */
export async function evaluateJobMatch(
  job: JobToMatch,
  candidate: CandidateContext,
  _options: { fast?: boolean } = {}
): Promise<MatchResult> {
  const resumeSkills = Array.from(new Set(
    candidate.resumeSkills.map((skill) => skill.trim()).filter(Boolean)
  ));
  const matchFingerprint = createMatchFingerprint(job, candidate);
  const normalizedResumeSkills = resumeSkills.join(' ');
  const jobText = `${job.title}\n${job.jd_text || ''}`;
  const jobRequirements = TECH_VOCABULARY.filter((skill) => containsWholePhrase(jobText, skill));
  const matchedRequirements = jobRequirements.filter((skill) => containsWholePhrase(normalizedResumeSkills, skill));
  const matchedSkills = resumeSkills.filter((skill) => containsWholePhrase(jobText, skill));
  const missingSkills = jobRequirements
    .filter((skill) => !containsWholePhrase(normalizedResumeSkills, skill))
    .slice(0, 8)
    .map(displaySkill);

  const keywordCoverage = jobRequirements.length
    ? Math.round((matchedRequirements.length / jobRequirements.length) * 100)
    : 0;
  const candidateSkillCoverage = resumeSkills.length
    ? Math.round((matchedSkills.length / resumeSkills.length) * 100)
    : 0;
  const targetRoles = candidate.targetRoles.map((role) => role.trim()).filter(Boolean);
  const roleFit = targetRoles.length
    ? Math.max(...targetRoles.map((role) => roleOverlap(role, job.title)))
    : null;

  // Without recognized requirements from the job description, do not infer a
  // match from a title alone. With requirements, blend actual skill coverage
  // (75%) and explicit target-role overlap (25%, when provided).
  const score = jobRequirements.length
    ? Math.max(0, Math.min(100, Math.round(keywordCoverage * (roleFit === null ? 1 : 0.75) + (roleFit ?? 0) * (roleFit === null ? 0 : 25))))
    : 0;

  const threshold = Number.isFinite(candidate.autoApplyThreshold)
    ? Math.max(0, Math.min(100, candidate.autoApplyThreshold))
    : 80;
  const band: MatchResult['band'] = score >= threshold
    ? 'auto'
    : score >= 60
      ? 'gap'
      : 'stretch';

  const reasons: string[] = [];
  if (!jobRequirements.length) {
    reasons.push('No recognized technical requirements were found in this job description; the match score is conservatively set to 0.');
  } else if (matchedRequirements.length) {
    reasons.push(`Your parsed resume lists ${matchedRequirements.slice(0, 4).map(displaySkill).join(', ')}, which also appear in the job description.`);
  }
  if (missingSkills.length) {
    reasons.push(`The job description mentions ${missingSkills.slice(0, 4).join(', ')}, which were not found in your parsed resume skills.`);
  }
  if (roleFit !== null) {
    reasons.push(roleFit > 0
      ? `The job title overlaps ${Math.round(roleFit * 100)}% with your saved target role(s).`
      : 'The job title does not overlap your saved target roles.');
  }
  if (!reasons.length) reasons.push('No overlap was found between the parsed resume skills and recognized job requirements.');

  const atsBreakdown = {
    keyword_coverage: keywordCoverage,
    skill_coverage: candidateSkillCoverage,
    final_score: keywordCoverage,
  };

  return {
    score,
    matched_skills: matchedSkills,
    missing_skills: missingSkills,
    reasons: reasons.slice(0, 3),
    band,
    explainability: `${score}% weighted resume/job overlap. ${reasons.join(' ')}`,
    ats_score: keywordCoverage,
    ats_breakdown: atsBreakdown,
    raw_analysis: {
      scoring_version: MATCH_SCORING_VERSION,
      candidate_fingerprint: matchFingerprint,
      recognized_job_requirements: jobRequirements.length,
      matched_job_requirements: matchedRequirements.length,
      keyword_coverage: keywordCoverage,
      candidate_skill_coverage: candidateSkillCoverage,
      role_overlap: roleFit,
      score_method: '75% recognized job-skill coverage + 25% saved target-role overlap; when target roles are absent, skill coverage alone.',
    },
    evaluated_at: Date.now(),
  };
}
