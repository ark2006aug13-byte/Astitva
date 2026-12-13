import 'server-only';

import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import { hasSupabaseServiceRole, supabaseAdmin } from '@/lib/supabase-admin';
import { onboardingDb } from '@/lib/onboarding-db';
import { jobPoolDb } from '@/lib/job-pool-db';
import { getLatestParsedResume } from '@/lib/resume-intelligence';
import { submissionDb } from '@/lib/submission-db';
import { storeLocalTailoredResume } from '@/lib/local-resume-storage';

export interface TailoredChangeItem {
  section: string;
  before: string;
  after: string;
  why: string;
}

export interface TailorResult {
  ok: boolean;
  error?: string;
  version_id?: string;
  pdf_url?: string;
  tailored_markdown?: string;
  change_log?: TailoredChangeItem[];
  ats_keywords_mapped?: string[];
  cover_letter?: string;
  ats_score?: number;
  ats_breakdown?: {
    keyword_coverage: number;
    skill_coverage: number;
    final_score: number;
  };
}

// Common tech skill vocabulary to check against hallucination & compute ATS keyword coverage
export const TECH_VOCABULARY = [
  'react', 'angular', 'vue', 'svelte', 'next.js', 'typescript', 'javascript',
  'python', 'django', 'flask', 'fastapi', 'java', 'spring', 'go', 'golang',
  'rust', 'c++', 'c#', '.net', 'ruby', 'rails', 'php', 'laravel', 'sql',
  'postgresql', 'mysql', 'mongodb', 'redis', 'elasticsearch', 'cassandra',
  'graphql', 'rest', 'grpc', 'docker', 'kubernetes', 'aws', 'gcp', 'azure',
  'terraform', 'ci/cd', 'jenkins', 'git', 'kafka', 'rabbitmq', 'microservices',
  'tailwind', 'css', 'html', 'node.js', 'express', 'linux', 'spark', 'hadoop'
];

function normalizeSkillSearchText(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9+#.]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function containsWholePhrase(text: string, phrase: string): boolean {
  const normalizedPhrase = normalizeSkillSearchText(phrase);
  if (!normalizedPhrase) return false;
  return (` ${normalizeSkillSearchText(text)} `).includes(` ${normalizedPhrase} `);
}

/**
 * Computes authentic ATS match score (% of JD keywords covered by verified candidate skills)
 */
export function computeAtsScore(
  jdText: string,
  verifiedSkills: string[],
  tailoredMarkdown?: string
): {
  atsScore: number;
  atsBreakdown: { keyword_coverage: number; skill_coverage: number; final_score: number };
  matchedKeywords: string[];
  totalJdKeywords: string[];
} {
  const jdKeywords = TECH_VOCABULARY.filter((skill) => containsWholePhrase(jdText, skill));
  const resumeSkillsText = verifiedSkills.join(' ');
  const matchedKeywords = jdKeywords.filter((keyword) => containsWholePhrase(resumeSkillsText, keyword));
  const keywordCoverage = jdKeywords.length
    ? Math.round((matchedKeywords.length / jdKeywords.length) * 100)
    : 0;

  const tailoredText = tailoredMarkdown || '';
  const skillsCovered = verifiedSkills.filter((skill) => containsWholePhrase(tailoredText, skill));
  const skillCoverage = verifiedSkills.length
    ? Math.round((skillsCovered.length / verifiedSkills.length) * 100)
    : 0;

  // Do not report a high score when no recognizable job requirements exist.
  const rawScore = jdKeywords.length
    ? Math.round(keywordCoverage * 0.7 + skillCoverage * 0.3)
    : 0;
  const atsScore = Math.max(0, Math.min(100, rawScore));
  const atsBreakdown = {
    keyword_coverage: keywordCoverage,
    skill_coverage: skillCoverage,
    final_score: atsScore,
  };

  return { atsScore, atsBreakdown, matchedKeywords, totalJdKeywords: jdKeywords };
}

/**
 * Validates that every recognized skill mentioned in the tailored text exists in resume_skills
 */
export function validateSkillsIntegrity(
  tailoredText: string,
  allowedSkills: string[]
): { valid: boolean; forbidden: string[] } {
  const sourceSkillsText = allowedSkills.join(' ');
  const forbidden = TECH_VOCABULARY.filter(
    (skill) => containsWholePhrase(tailoredText, skill) && !containsWholePhrase(sourceSkillsText, skill)
  );
  return { valid: forbidden.length === 0, forbidden };
}

/** Build a short letter using only the candidate's explicit resume-listed skills. */
export function generateCoverLetter(
  candidateName: string,
  company: string,
  role: string,
  topSkills: string[]
): string {
  const safeSkills = topSkills.map((skill) => skill.trim()).filter(Boolean).slice(0, 3);
  const skillSentence = safeSkills.length
    ? `My resume lists skills in ${safeSkills.join(', ')}.`
    : 'Please see my attached resume for my background and qualifications.';

  return [
    `Dear Hiring Team at ${company},`,
    `I am applying for the ${role} position. ${skillSentence}`,
    'I would welcome the opportunity to discuss how the experience and qualifications described in my resume relate to the role. I have kept this note limited to information present in my resume.',
    `Sincerely,\n${candidateName}`,
  ].join('\n\n');
}

/**
 * Generates an authentic, clean one-page PDF using pdf-lib
 */
export async function generateResumePdf(data: {
  fullName: string;
  email: string;
  phone: string;
  location: string;
  linkedin: string;
  title: string;
  company: string;
  summary: string;
  skills: string[];
  experience: Array<{ company: string; role: string; period: string; bullets: string[] }>;
  education: Array<{ degree?: string; school?: string; year?: string }>;
}): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([595.28, 841.89]); // A4 dimensions
  const { height, width } = page.getSize();

  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  let y = height - 45;

  // Header: Full Name
  page.drawText(data.fullName.toUpperCase(), {
    x: 45,
    y,
    size: 18,
    font: boldFont,
    color: rgb(0.06, 0.09, 0.16), // #342725
  });
  y -= 16;

  // Subtitle: Target Title
  page.drawText(`${data.title} • Tailored for ${data.company}`, {
    x: 45,
    y,
    size: 11,
    font: boldFont,
    color: rgb(0.03, 0.57, 0.7), // #BD5D52 Cyan-600
  });
  y -= 14;

  // Show only contact details explicitly supplied in the profile.
  const contactLine = [data.location, data.email, data.phone, data.linkedin]
    .map((value) => value.trim())
    .filter(Boolean)
    .join(' | ');
  if (contactLine) {
    page.drawText(contactLine, {
      x: 45,
      y,
      size: 8.5,
      font,
      color: rgb(0.28, 0.33, 0.41), // #6F5D59
    });
    y -= 16;
  }

  // Section divider line
  page.drawLine({
    start: { x: 45, y },
    end: { x: width - 45, y },
    thickness: 1,
    color: rgb(0.88, 0.91, 0.94), // #EFDFDB
  });
  y -= 18;

  // Draw only resume text that was explicitly extracted from the source.
  if (data.summary.trim()) {
    page.drawText('PROFESSIONAL SUMMARY', {
      x: 45,
      y,
      size: 10,
      font: boldFont,
      color: rgb(0.06, 0.09, 0.16),
    });
    y -= 14;

    let line = '';
    for (const word of data.summary.split(/\s+/)) {
      const testLine = line + (line ? ' ' : '') + word;
      if (font.widthOfTextAtSize(testLine, 9) > width - 90 && line) {
        page.drawText(line, { x: 45, y, size: 9, font, color: rgb(0.2, 0.25, 0.33) });
        y -= 12;
        line = word;
      } else {
        line = testLine;
      }
    }
    if (line) {
      page.drawText(line, { x: 45, y, size: 9, font, color: rgb(0.2, 0.25, 0.33) });
      y -= 18;
    }
  }

  if (data.skills.length > 0) {
    page.drawText('RESUME-LISTED SKILLS', {
      x: 45,
      y,
      size: 10,
      font: boldFont,
      color: rgb(0.06, 0.09, 0.16),
    });
    y -= 14;

    const skillsText = data.skills.join('  •  ');
    page.drawText(skillsText, {
      x: 45,
      y,
      size: 8.5,
      font,
      color: rgb(0.03, 0.57, 0.7),
    });
    y -= 20;
  }

  if (data.experience.length > 0) {
    page.drawText('WORK EXPERIENCE', {
      x: 45,
      y,
      size: 10,
      font: boldFont,
      color: rgb(0.06, 0.09, 0.16),
    });
    y -= 16;

    for (const exp of data.experience) {
      const heading = [exp.role, exp.company].filter(Boolean).join(' — ');
      if (heading) {
        page.drawText(heading, {
          x: 45,
          y,
          size: 9.5,
          font: boldFont,
          color: rgb(0.06, 0.09, 0.16),
        });
      }
      if (exp.period) {
        page.drawText(exp.period, {
          x: width - 140,
          y,
          size: 8.5,
          font,
          color: rgb(0.58, 0.64, 0.72),
        });
      }
      y -= 14;

      for (const bullet of exp.bullets) {
        page.drawText(`•  ${bullet}`, {
          x: 52,
          y,
          size: 8.5,
          font,
          color: rgb(0.28, 0.33, 0.41),
        });
        y -= 12;
      }
      y -= 10;
    }
  }

  if (data.education.length > 0) {
    page.drawText('EDUCATION', {
      x: 45,
      y,
      size: 10,
      font: boldFont,
      color: rgb(0.06, 0.09, 0.16),
    });
    y -= 14;
    for (const item of data.education) {
      const educationLine = [item.degree, item.school, item.year].filter(Boolean).join(' — ');
      if (!educationLine) continue;
      page.drawText(educationLine, { x: 45, y, size: 9, font, color: rgb(0.2, 0.25, 0.33) });
      y -= 13;
    }
  }

  return await pdfDoc.save();
}

/**
 * Main Tailor Agent Pipeline
 */
export async function runTailorAgent(
  userId: string,
  jobId: string
): Promise<TailorResult> {
  // 1. Load the user's profile and only a resume processed by the current
  // source-grounded parser. Legacy/sample parser output is not used for tailoring.
  const profile = await onboardingDb.getProfile(userId);
  if (!profile) return { ok: false, error: 'profile_required' };
  const parsedResume = await getLatestParsedResume(userId);
  if (!parsedResume) return { ok: false, error: 'resume_required' };
  if (!profile.full_name?.trim()) return { ok: false, error: 'candidate_name_required' };
  if (!hasSupabaseServiceRole && process.env.NODE_ENV === 'production') {
    return { ok: false, error: 'private_storage_not_configured' };
  }

  const candidateName = profile.full_name.trim();

  // 2. Load a real job record. An absent listing is not replaced with a sample role.
  let jobTitle = '';
  let company = '';
  let jdText = '';
  try {
    // Read from the same centralized pool used by matching. This supports the
    // in-memory local fixture path without requiring Scout or Supabase to load
    // first in this Next.js route bundle.
    const pooledJob = await jobPoolDb.getJobById(jobId);
    if (pooledJob) {
      jobTitle = pooledJob.title || '';
      company = pooledJob.company || '';
      jdText = pooledJob.jd_text || '';
    }
  } catch (error) {
    console.warn('[TailorAgent] Job lookup exception:', error);
  }
  if (!jobTitle || !company || !jdText) {
    const memoryJob = (globalThis as any).__scoutJobs__?.get(jobId);
    if (memoryJob) {
      jobTitle = memoryJob.title || '';
      company = memoryJob.company || '';
      jdText = memoryJob.jd_text || '';
    }
  }
  if (!jobTitle || !company || !jdText) return { ok: false, error: 'job_not_found' };

  const candidateResumeText = [
    parsedResume.summary,
    ...parsedResume.skills,
    ...parsedResume.experience.flatMap((item) => [item.title, ...item.points]),
  ].join(' ');
  const skillAppearsInResume = (skill: string) => containsWholePhrase(candidateResumeText, skill);

  const allowedSkills = Array.from(new Set([
    ...parsedResume.skills,
    ...TECH_VOCABULARY.filter(skillAppearsInResume),
  ]));
  if (!parsedResume.summary && allowedSkills.length === 0 && parsedResume.experience.length === 0 && parsedResume.education.length === 0) {
    return { ok: false, error: 'resume_content_insufficient' };
  }

  const jdContainsSkill = (skill: string) => containsWholePhrase(jdText, skill);

  const prioritizedSkills = [
    ...allowedSkills.filter(jdContainsSkill),
    ...allowedSkills.filter((skill) => !jdContainsSkill(skill)),
  ];
  const topMatchedSkills = prioritizedSkills.slice(0, 4);

  // 3. Preserve source wording and details; only reorder skills that are present
  // in both the resume and the job description. No synthetic achievements/dates.
  const tailoredSummary = parsedResume.summary.trim();
  const experienceMarkdown = parsedResume.experience.map((item) => {
    const heading = [item.title, item.company].filter(Boolean).join(' at ');
    const period = [item.start, item.end].filter(Boolean).join(' – ');
    const titleLine = `- **${heading}**${period ? ` (${period})` : ''}`;
    return [titleLine, ...item.points.map((point) => `  - ${point}`)].join('\n');
  });
  const educationMarkdown = parsedResume.education.map((item) =>
    [item.degree, item.school, item.year].filter(Boolean).join(' — ')
  ).filter(Boolean);
  const sections = [
    `# ${candidateName}`,
    `**Target Role:** ${jobTitle} at ${company}`,
    allowedSkills.length ? `## Resume-listed Skills\n${prioritizedSkills.join(', ')}` : '',
    tailoredSummary ? `## Professional Summary\n${tailoredSummary}` : '',
    experienceMarkdown.length ? `## Experience\n${experienceMarkdown.join('\n')}` : '',
    educationMarkdown.length ? `## Education\n${educationMarkdown.map((line) => `- ${line}`).join('\n')}` : '',
  ].filter(Boolean);
  const tailoredMarkdown = sections.join('\n\n');

  // 4. Strict skill-token validation. Every technical term must be present in
  // the source-grounded resume fields above.
  const resumeOnlyText = [
    tailoredSummary,
    prioritizedSkills.join(', '),
    ...parsedResume.experience.flatMap((item) => [item.title, ...item.points]),
  ].join('\n');
  const validation = validateSkillsIntegrity(resumeOnlyText, allowedSkills);
  if (!validation.valid) return { ok: false, error: 'source_grounding_check_failed' };

  // 5. Audit trail reports a skills reorder only; unchanged source prose remains unchanged.
  const changeLog: TailoredChangeItem[] = [
    {
      section: 'Source content',
      before: tailoredSummary || allowedSkills.join(', '),
      after: tailoredSummary || allowedSkills.join(', '),
      why: 'Resume summary, work history, dates, and achievements were not rewritten or supplemented with unverified claims.',
    },
  ];
  const originalSkills = [...allowedSkills];
  if (prioritizedSkills.join('\u0000') !== originalSkills.join('\u0000')) {
    changeLog.push({
      section: 'Skills order',
      before: originalSkills.join(', '),
      after: prioritizedSkills.join(', '),
      why: 'Resume-listed skills that also appear in the job description were moved earlier; no new skill was added.',
    });
  }

  // 6. Cover letter uses only extracted skills and the actual target listing.
  const coverLetter = generateCoverLetter(candidateName, company, jobTitle, topMatchedSkills);

  // 7. Render a PDF using only parsed resume content and explicitly entered profile details.
  const pdfBytes = await generateResumePdf({
    fullName: candidateName,
    email: '',
    phone: profile.phone || '',
    location: [profile.city, profile.state, profile.country].filter(Boolean).join(', '),
    linkedin: profile.linkedin_url || '',
    title: jobTitle,
    company,
    summary: tailoredSummary,
    skills: prioritizedSkills,
    experience: parsedResume.experience.map((item) => ({
      company: item.company,
      role: item.title,
      period: [item.start, item.end].filter(Boolean).join(' – '),
      bullets: item.points,
    })),
    education: parsedResume.education,
  });

  // 8. Keep the PDF private. Production uses the private Supabase bucket;
  // local judging keeps bytes in process memory behind the authenticated file route.
  const versionId = `ver-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const fileName = `${userId}/${jobId}_${versionId}.pdf`;
  const pdfUrl = `/api/resume/versions/${encodeURIComponent(versionId)}/file`;

  if (hasSupabaseServiceRole) {
    const { error: uploadError } = await supabaseAdmin.storage
      .from('tailored-resumes')
      .upload(fileName, pdfBytes, {
        contentType: 'application/pdf',
        upsert: true,
      });
    if (uploadError) {
      console.error('[TailorAgent] Private resume upload failed:', uploadError.message);
      return { ok: false, error: 'private_resume_upload_failed' };
    }
  } else {
    storeLocalTailoredResume(userId, versionId, pdfBytes);
  }

  // 9. Dynamically compute authentic ATS score (% of JD keywords covered * 0.7 + % skills * 0.3 clamped 40-95)
  const { atsScore, atsBreakdown, matchedKeywords } = computeAtsScore(jdText, allowedSkills, tailoredMarkdown);

  const savedVersion = await submissionDb.saveResumeVersion({
    id: versionId,
    job_id: jobId,
    user_id: userId,
    pdf_url: pdfUrl,
    tailored_markdown: tailoredMarkdown,
    change_log: changeLog,
    cover_letter: coverLetter,
    ats_score: atsScore,
    ats_breakdown: atsBreakdown,
    ats_keywords_mapped: matchedKeywords,
  });

  return {
    ok: true,
    version_id: savedVersion.id,
    pdf_url: savedVersion.pdf_url,
    tailored_markdown: savedVersion.tailored_markdown,
    change_log: savedVersion.change_log,
    ats_keywords_mapped: savedVersion.ats_keywords_mapped,
    cover_letter: savedVersion.cover_letter,
    ats_score: savedVersion.ats_score,
    ats_breakdown: savedVersion.ats_breakdown,
  };
}
