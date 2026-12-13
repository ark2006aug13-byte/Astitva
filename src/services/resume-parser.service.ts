import {
  extractRawTextFromBuffer,
  parseResumeWithLLM,
  type ParsedResume,
} from '../lib/resume-parsing-core';

export interface ExtractedSkillPreview {
  parsed: ParsedResume;
  topSkills: string[];
  summary: string;
  parseMethod: 'llm' | 'fallback';
  extractedAt: string;
}

export class ResumeParserService {
  /** Extract text once and retain only explicitly parsed structured fields. */
  static async extractInitialPreview(
    buffer: Buffer,
    fileName: string,
    declaredMimeType?: string
  ): Promise<ExtractedSkillPreview> {
    const rawText = await extractRawTextFromBuffer(buffer, fileName, declaredMimeType);
    const { parsed, method } = await parseResumeWithLLM(rawText);

    return {
      parsed,
      topSkills: parsed.skills,
      summary: parsed.summary,
      parseMethod: method,
      extractedAt: new Date().toISOString(),
    };
  }
}
