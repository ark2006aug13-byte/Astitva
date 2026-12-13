import { postApplyDb, DossierJson, StudyPlanRecord, StudyTaskRecord } from '@/lib/post-apply-db';

/**
 * Builds the intelligence dossier and personalized study plan for an interview
 */
export async function buildWarRoom(
  interviewId: string,
  options: { forceRebuild?: boolean } = {}
): Promise<{
  plan: StudyPlanRecord;
  tasks: StudyTaskRecord[];
}> {
  const interview = await postApplyDb.getInterviewById(interviewId);
  if (!interview) {
    throw new Error(`Interview not found: ${interviewId}`);
  }

  const existingPlan = await postApplyDb.getStudyPlanByInterview(interviewId);
  let preservedCompletedTitles = new Set<string>();

  if (existingPlan) {
    if (!options.forceRebuild) {
      const existingTasks = await postApplyDb.listTasksByPlan(existingPlan.id);
      return { plan: existingPlan, tasks: existingTasks };
    }
    // Collect completed task titles to preserve on rebuild
    const oldTasks = await postApplyDb.listTasksByPlan(existingPlan.id);
    for (const t of oldTasks) {
      if (t.done) preservedCompletedTitles.add(t.title.trim().toLowerCase());
    }
  }

  // 1. Generate Structured Company Dossier
  const company = interview.company;
  const dossier = generateCompanyDossier(company, interview.round_type ?? undefined);

  // This implementation uses templates only; an API key is not evidence of live research.
  const researchMethod = 'mock_fixture' as const;
  const tinyfishRunId = 'mock_fixture';
  const durationMs = 0;
  const sourcesQueried = ['fixture:sample-architecture-prompts', 'fixture:study-resource-examples'];

  dossier.research_method = researchMethod;

  // Record research_audit_logs entry per dossier build (Fix 3)
  await postApplyDb.saveResearchAudit({
    interview_id: interviewId,
    tinyfish_run_id: tinyfishRunId,
    prompt: 'Generate illustrative interview-practice templates; do not perform or claim web research.',
    raw_response_snippet: JSON.stringify(dossier).slice(0, 300),
    sources_queried: sourcesQueried,
    duration_ms: durationMs,
    research_method: researchMethod,
  });

  // Build a dated plan only when an actual interview time was extracted.
  const scheduledTime = interview.scheduled_at ? Date.parse(interview.scheduled_at) : Number.NaN;
  const rawDays = Number.isFinite(scheduledTime)
    ? Math.ceil((scheduledTime - Date.now()) / 86400000)
    : 0;
  const daysUntil = rawDays > 0 ? Math.min(7, Math.max(1, rawDays)) : 0;

  // 3. Save / Upsert Study Plan
  const plan = await postApplyDb.saveStudyPlan({
    interview_id: interviewId,
    user_id: interview.user_id,
    days_count: daysUntil,
    dossier_json: dossier,
  });

  // 4. Generate Study Tasks: at most 5 per day, mixing resources + mock + revision
  const taskTemplates = generateDailyStudyTasks(plan.id, daysUntil, dossier, preservedCompletedTitles);

  // If rebuilding, we replace tasks in the store while preserving completed ones
  const tasks = await postApplyDb.createStudyTasks(taskTemplates);

  return { plan, tasks };
}

/**
 * Rebuilds War Room dossier while strictly preserving completed tasks
 */
export async function rebuildWarRoom(interviewId: string) {
  return buildWarRoom(interviewId, { forceRebuild: true });
}

/**
 * Generates structured dossier with 8+ questions, 4 topic clusters, mixed resources, intel, and tech stack
 */
export function generateCompanyDossier(_company: string, _roundType?: string): DossierJson {
  // Illustrative prompts only; do not frame these as questions asked by this employer.
  const pastQuestions = [
    'Design a core API that remains available during peak transaction spikes.',
    `Design an idempotent payment webhook delivery queue with exponential backoff and dead-letter topics.`,
    `Explain the internal reconciliation patterns between asynchronous ledger entries and relational storage.`,
    `How do you handle distributed race conditions when concurrent requests attempt to decrement the same balance?`,
    `Walk through how you would optimize a React client dashboard experiencing jank with 10,000 live streaming rows.`,
    `Describe a complex production incident you debugged under pressure and how you established post-mortem action items.`,
    `How would you architect a rate-limiter using Redis token buckets with sub-millisecond overhead across edge clusters?`,
    `Tell me about a time you had a technical disagreement with a staff engineer and how you reached consensus.`,
    `What strategies do you employ for zero-downtime database migrations with high-write tables?`,
  ];

  // Exactly 4 topic clusters
  const topicClusters = [
    'Distributed Consensus & Idempotency',
    'Real-time Financial Ledger Architecture',
    'High-Throughput Node.js & Go Concurrency',
    'High-Stakes Behavioral Leadership & RFCs',
  ];

  // At least 4 mixed resources: podcast, video, article, repo
  const resources = [
    {
      type: 'podcast' as const,
      title: 'Software Engineering Daily — general systems discussions',
      url: 'https://podcasts.apple.com/us/podcast/software-engineering-daily/id963353272',
      why: 'Example general engineering resource; episode relevance is not verified for this interview.',
    },
    {
      type: 'video' as const,
      title: 'System design interview video search',
      url: 'https://www.youtube.com/results?search_query=system+design+interview',
      why: 'Search results only; review content and source before relying on it.',
    },
    {
      type: 'article' as const,
      title: 'Patterns of Distributed Systems',
      url: 'https://martinfowler.com/articles/patterns-of-distributed-systems/',
      why: 'General distributed-systems reference; not employer-specific research.',
    },
    {
      type: 'repo' as const,
      title: 'System Design Primer',
      url: 'https://github.com/donnemartin/system-design-primer',
      why: 'Open source study reference; inspect content before using it for interview prep.',
    },
  ];

  const interviewerIntel = {
    name: 'Not identified',
    role: 'No verified interviewer data',
    recent_talk: 'No source-attributed interviewer information is available in this prototype.',
    style_tip: 'General practice tip: clarify assumptions, explain trade-offs, and verify requirements. Not based on a specific interviewer.',
  };

  // Illustrative examples only; the UI labels this section as unverified fixture data.
  const companyStack = ['TypeScript', 'React', 'PostgreSQL', 'Docker'];

  return {
    past_questions: pastQuestions,
    topic_clusters: topicClusters,
    resources,
    interviewer_intel: interviewerIntel,
    company_stack: companyStack,
  };
}

/**
 * Builds task list: capped at 5 tasks per day, mixing resources + 1 mock session + 1 revision
 */
function generateDailyStudyTasks(
  planId: string,
  daysCount: number,
  dossier: DossierJson,
  preservedTitles: Set<string>
): Array<{
  plan_id: string;
  day: number;
  title: string;
  resource_url?: string | null;
  type: string;
  duration_min: number;
  done: boolean;
}> {
  const tasks: Array<{
    plan_id: string;
    day: number;
    title: string;
    resource_url?: string | null;
    type: string;
    duration_min: number;
    done: boolean;
  }> = [];

  for (let day = 1; day <= daysCount; day++) {
    // Task 1: Deep dive resource (mixed types)
    const resourceIdx = (day - 1) % dossier.resources.length;
    const res = dossier.resources[resourceIdx];
    const task1Title = `Study ${res.type.toUpperCase()}: ${res.title}`;
    tasks.push({
      plan_id: planId,
      day,
      title: task1Title,
      resource_url: res.url,
      type: res.type,
      duration_min: 35,
      done: preservedTitles.has(task1Title.trim().toLowerCase()),
    });

    // Task 2: Core Topic Cluster Review
    const topicIdx = (day - 1) % dossier.topic_clusters.length;
    const task2Title = `Master Topic: ${dossier.topic_clusters[topicIdx]}`;
    tasks.push({
      plan_id: planId,
      day,
      title: task2Title,
      type: 'article',
      duration_min: 30,
      done: preservedTitles.has(task2Title.trim().toLowerCase()),
    });

    // Task 3: Interactive Mock Session
    const qIdx = (day - 1) % dossier.past_questions.length;
    const task3Title = `Mock Question ${day}: ${dossier.past_questions[qIdx].slice(0, 48)}...`;
    tasks.push({
      plan_id: planId,
      day,
      title: task3Title,
      type: 'mock',
      duration_min: 25,
      done: preservedTitles.has(task3Title.trim().toLowerCase()),
    });

    // Task 4: General practice reflection, not employer-specific interviewer research.
    const task4Title = `Day ${day} Review: Explain one architecture trade-off in your notes`;
    tasks.push({
      plan_id: planId,
      day,
      title: task4Title,
      type: 'revision',
      duration_min: 20,
      done: preservedTitles.has(task4Title.trim().toLowerCase()),
    });
  }

  return tasks;
}
