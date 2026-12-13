/**
 * TinyFish AI SDK Client Wrapper
 * Implements real scraping across LinkedIn, Wellfound, and Career Pages
 * with 3-retry exponential backoff and graceful degradation.
 */

import { generateFixturePoolBatch } from '@/lib/sources';

export type PortalType = 'workday' | 'greenhouse' | 'lever' | 'linkedin' | 'custom';

export interface TinyFishDiscoveredJob {
  title: string;
  company: string;
  location: string;
  salary_min: number | null;
  salary_max: number | null;
  jd_text: string;
  url: string;
  portal_type: PortalType;
  posted_at: string; // ISO date string
  source?: string;
}

export interface ScrapingProgressEvent {
  step: 'linkedin' | 'wellfound' | 'career_pages' | 'deduping' | 'complete';
  message: string;
  jobs_found: number;
}

/**
 * Detects applicant tracking portal type from target URL
 */
export function detectPortalType(url: string): PortalType {
  const lower = url.toLowerCase();
  if (lower.includes('myworkdayjobs.com') || lower.includes('workday')) return 'workday';
  if (lower.includes('greenhouse.io') || lower.includes('boards.greenhouse')) return 'greenhouse';
  if (lower.includes('lever.co') || lower.includes('jobs.lever')) return 'lever';
  if (lower.includes('linkedin.com')) return 'linkedin';
  return 'custom';
}

/**
 * Parses relative human dates like "2 days ago", "1 week ago", "3 hours ago" into an ISO string
 */
export function parseRelativeDate(dateStr?: string): string {
  if (!dateStr?.trim()) return '';

  const text = dateStr.toLowerCase().trim();
  const now = Date.now();

  const hoursMatch = text.match(/(\d+)\s*(?:h|hr|hour|hours)/);
  if (hoursMatch) {
    return new Date(now - parseInt(hoursMatch[1], 10) * 3600000).toISOString();
  }

  const daysMatch = text.match(/(\d+)\s*(?:d|day|days)/);
  if (daysMatch) {
    return new Date(now - parseInt(daysMatch[1], 10) * 86400000).toISOString();
  }

  const weeksMatch = text.match(/(\d+)\s*(?:w|wk|week|weeks)/);
  if (weeksMatch) {
    return new Date(now - parseInt(weeksMatch[1], 10) * 7 * 86400000).toISOString();
  }

  const parsed = Date.parse(dateStr);
  if (!isNaN(parsed)) {
    return new Date(parsed).toISOString();
  }

  return '';
}

/**
 * Executes an async task with 3-retry exponential backoff and 30s timeout per attempt
 */
export async function withRetry<T>(
  fn: (signal: AbortSignal) => Promise<T>,
  retries = 3,
  baseDelayMs = 1000,
  timeoutMs = 30000
): Promise<T> {
  let lastError: unknown;

  for (let attempt = 1; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => {
      controller.abort(new Error(`TinyFish request timed out after ${timeoutMs / 1000}s`));
    }, timeoutMs);

    try {
      const result = await fn(controller.signal);
      clearTimeout(timeoutId);
      return result;
    } catch (err: unknown) {
      clearTimeout(timeoutId);
      lastError = err;
      if (attempt < retries) {
        const delay = baseDelayMs * Math.pow(2, attempt - 1); // 1s, 2s, 4s
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }
  }

  throw lastError;
}

/**
 * Discovers job postings across LinkedIn, Wellfound, and Career Pages using TinyFish
 */

// ============================================================================
// Runtime Guard: Matching path makes ZERO TinyFish calls
// Budget Guard: Track calls per ingestion run
// ============================================================================
let matchingContextActive = false;
let tinyfishCallsCounter = 0;

export function setMatchingContext(active: boolean) {
  matchingContextActive = active;
}

export function isMatchingContextActive(): boolean {
  return matchingContextActive;
}

export function assertNoTinyFishInMatching(operationName: string) {
  if (matchingContextActive) {
    throw new Error('TinyFish used in matching path - must stay local');
  }
}

export function trackTinyFishCall(): number {
  tinyfishCallsCounter++;
  return tinyfishCallsCounter;
}

export function getTinyFishCallsCount(): number {
  return tinyfishCallsCounter;
}

export function resetTinyFishCallsCount(): void {
  tinyfishCallsCounter = 0;
}

export async function searchJobsWithTinyFish(
  query: string,
  options: {
    targetRole?: string;
    skills?: string[];
    location?: string;
    limit?: number;
    onProgress?: (event: ScrapingProgressEvent) => void;
  } = {}
): Promise<{
  jobs: TinyFishDiscoveredJob[];
  scraped_live: boolean;
  sources: string[];
  last_scan_timestamp: string;
}> {
  assertNoTinyFishInMatching('searchJobsWithTinyFish');
  trackTinyFishCall();
  const apiKey = process.env.TINYFISH_API_KEY || '';
  const isKeyValid = Boolean(apiKey && apiKey.trim() && !apiKey.includes('placeholder'));
  const timestamp = new Date().toISOString();

  if (isKeyValid) {
    try {
      const liveJobs: TinyFishDiscoveredJob[] = [];
      const { TinyFish } = await import('@tiny-fish/sdk');
      const client = new TinyFish({ apiKey });

      // 1. Search LinkedIn Public Jobs
      options.onProgress?.({
        step: 'linkedin',
        message: 'Scanning LinkedIn public jobs...',
        jobs_found: liveJobs.length,
      });

      const runQueryWithTimeout = async (queryStr: string) => {
        return Promise.race([
          client.search.query({ query: queryStr }),
          new Promise((_, reject) => setTimeout(() => reject(new Error('TinyFish search timeout')), 2000)),
        ]);
      };

      const [liSettled, wfSettled, cpSettled] = await Promise.allSettled([
        runQueryWithTimeout(`site:linkedin.com/jobs/view "${options.targetRole || query}" "${options.location || 'Remote'}"`),
        runQueryWithTimeout(`site:wellfound.com/jobs "${options.targetRole || query}" hiring`),
        runQueryWithTimeout(`(site:boards.greenhouse.io OR site:jobs.lever.co OR site:myworkdayjobs.com) "${options.targetRole || query}"`),
      ]);

      if (liSettled.status === 'fulfilled' && liSettled.value && Array.isArray((liSettled.value as any).results)) {
        for (const item of (liSettled.value as any).results.slice(0, 5)) {
          const parsed = parseTinyFishItem(item, 'LinkedIn', options);
          if (parsed) liveJobs.push(parsed);
        }
      }

      if (wfSettled.status === 'fulfilled' && wfSettled.value && Array.isArray((wfSettled.value as any).results)) {
        for (const item of (wfSettled.value as any).results.slice(0, 5)) {
          const parsed = parseTinyFishItem(item, 'Wellfound', options);
          if (parsed) liveJobs.push(parsed);
        }
      }

      if (cpSettled.status === 'fulfilled' && cpSettled.value && Array.isArray((cpSettled.value as any).results)) {
        for (const item of (cpSettled.value as any).results.slice(0, 5)) {
          const parsed = parseTinyFishItem(item, 'CareerPage', options);
          if (parsed) liveJobs.push(parsed);
        }
      }

      options.onProgress?.({
        step: 'complete',
        message: `Live search completed. Returned ${liveJobs.length} listing results. Review source links before relying on availability.`,
        jobs_found: liveJobs.length,
      });

      return {
        jobs: liveJobs.slice(0, Math.max(options.limit || 20, 15)),
        scraped_live: true,
        sources: ['LinkedIn (Public)', 'Wellfound', 'Company ATS Portals'],
        last_scan_timestamp: timestamp,
      };
    } catch (apiErr) {
      console.warn('TinyFish live search failed:', apiErr);
    }
  }

  if (process.env.NODE_ENV === 'production') {
    options.onProgress?.({
      step: 'complete',
      message: 'Live job search is not configured. Sample listings are disabled in production.',
      jobs_found: 0,
    });
    return { jobs: [], scraped_live: false, sources: [], last_scan_timestamp: timestamp };
  }

  // Development-only fixtures keep local UI flows testable. These are not live
  // listings and are explicitly tagged so they cannot be mistaken for offers.
  const fixtureJobs = generateFixturePoolBatch(query, options.limit ?? 12).map((job) => ({
    ...job,
    portal_type: detectPortalType(job.url),
    source: 'CareerPilot Demo Fixture',
  }));
  options.onProgress?.({
    step: 'complete',
    message: `Using ${fixtureJobs.length} CareerPilot sample listings; they are not verified live jobs.`,
    jobs_found: fixtureJobs.length,
  });
  return {
    jobs: fixtureJobs,
    scraped_live: false,
    sources: ['CareerPilot Demo Fixtures'],
    last_scan_timestamp: timestamp,
  };
}

function parseTinyFishItem(
  item: any,
  sourceName: string,
  _options: { targetRole?: string; location?: string; skills?: string[] }
): TinyFishDiscoveredJob | null {
  if (!item || typeof item.title !== 'string') return null;

  const title = item.title.replace(/\s*[-–|].*$/, '').trim();
  const companyMatch = item.title.match(/[-–|]\s*([A-Za-z0-9&.'\s]+?)(?:$|\s*[-–|])/);
  const company = typeof item.company === 'string' && item.company.trim()
    ? item.company.trim()
    : companyMatch?.[1]?.trim() || '';
  const sourceUrl = typeof item.url === 'string' ? item.url.trim() : '';
  if (!title || !company || !sourceUrl) return null;

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(sourceUrl);
  } catch {
    return null;
  }
  if (parsedUrl.protocol !== 'https:') return null;

  const salaryValue = (value: unknown): number | null => {
    if (value === null || value === undefined || value === '') return null;
    const numeric = typeof value === 'number' ? value : Number(value);
    return Number.isFinite(numeric) && numeric >= 0 ? numeric : null;
  };
  const snippet = [item.snippet, item.description]
    .find((value) => typeof value === 'string' && value.trim())?.trim() || '';

  return {
    title,
    company,
    location: typeof item.location === 'string' ? item.location.trim() : '',
    salary_min: salaryValue(item.salary_min),
    salary_max: salaryValue(item.salary_max),
    jd_text: snippet,
    url: parsedUrl.toString(),
    portal_type: detectPortalType(parsedUrl.toString()),
    posted_at: parseRelativeDate(typeof item.date === 'string' ? item.date : undefined),
    source: sourceName,
  };
}

/**
 * Company enrichment is disabled until a structured, source-attributed adapter exists.
 */
export async function researchCompanyWithTinyFish(_companyName: string): Promise<{
  size: string | null;
  industry: string | null;
  tech_stack: string[];
  website: string | null;
} | null> {
  // This adapter currently has no structured, source-attributed enrichment parser.
  // Returning unknown is safer than manufacturing company size, stack, or domain.
  return null;
}
