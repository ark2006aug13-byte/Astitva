-- CareerPilot initial Supabase schema
-- Intended for a fresh project. This migration is additive: it does not drop
-- policies, delete existing rows, truncate tables, or rewrite stored data.
-- Private candidate data is accessed only by the server after authentication.

-- ---------------------------------------------------------------------------
-- Candidate profile and preferences
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key default gen_random_uuid(),
  user_id text not null unique,
  full_name text,
  email text,
  phone text,
  city text,
  state text,
  country text,
  linkedin_url text,
  github_url text,
  portfolio_url text,
  work_authorization text,
  notice_period text,
  employment_status text,
  current_company text,
  current_title text,
  years_experience numeric,
  current_ctc numeric,
  expected_ctc numeric,
  currency text default 'INR',
  remote_policy text,
  target_roles text[] default '{}',
  target_locations text[] default '{}',
  willing_to_relocate boolean,
  willing_to_travel boolean,
  resume_url text,
  resume_file_name text,
  resume_skills text[] default '{}',
  learning_skills text[] default '{}',
  onboarding_complete boolean not null default false,
  updated_at timestamptz not null default now()
);

create table if not exists public.preferences (
  user_id text primary key,
  mode text not null default 'copilot',
  auto_apply_threshold integer not null default 80,
  daily_cap integer not null default 5,
  min_salary numeric,
  blocked_companies text[] default '{}',
  notify_email boolean not null default true,
  notify_whatsapp boolean not null default false,
  notify_telegram boolean not null default false
);

create table if not exists public.screening_answers (
  user_id text primary key,
  authorized_to_work boolean,
  requires_sponsorship boolean,
  about_yourself text,
  why_leaving text,
  why_this_role text,
  challenging_project text,
  salary_statement text,
  ai_drafted boolean not null default false
);

create table if not exists public.integrations (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  provider text not null,
  status text not null default 'pending',
  meta jsonb,
  unique (user_id, provider)
);

create table if not exists public.resumes (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  resume_url text,
  parsed_json jsonb,
  parser_version text,
  created_at timestamptz not null default now()
);

create index if not exists idx_resumes_user_created
  on public.resumes (user_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Job pool and candidate-specific matches
-- IDs are text because the application generates non-UUID job identifiers.
-- ---------------------------------------------------------------------------
create table if not exists public.jobs (
  id text primary key,
  canonical_key text unique,
  title text not null,
  company text not null,
  company_id text,
  location text,
  is_remote boolean not null default false,
  category text,
  salary_min numeric,
  salary_max numeric,
  salary_norm_min integer,
  salary_norm_max integer,
  jd_text text,
  url text,
  source_urls text[] not null default '{}',
  portal_type text not null default 'custom',
  posted_at timestamptz,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  status text not null default 'open',
  ghost_flag boolean not null default false,
  repost_count integer not null default 1,
  ingestion_method text not null default 'unknown',
  created_at timestamptz not null default now()
);

create index if not exists idx_jobs_status_category
  on public.jobs (status, category);
create index if not exists idx_jobs_last_seen
  on public.jobs (last_seen_at desc);
create unique index if not exists idx_jobs_company_lower_title
  on public.jobs (company, lower(title));

create table if not exists public.job_matches (
  id uuid primary key default gen_random_uuid(),
  job_id text not null references public.jobs(id) on delete cascade,
  user_id text not null,
  score integer not null,
  band text not null,
  matched_skills text[] not null default '{}',
  missing_skills text[] not null default '{}',
  reasons text[] not null default '{}',
  raw_analysis jsonb,
  created_at timestamptz not null default now(),
  unique (job_id, user_id)
);

create index if not exists idx_job_matches_user_score
  on public.job_matches (user_id, score desc);

create table if not exists public.job_matches_cache (
  user_id text not null,
  job_id text not null,
  score integer not null,
  band text not null,
  matched_skills text[] not null default '{}',
  missing_skills text[] not null default '{}',
  reasons text[] not null default '{}',
  scoring_version text,
  candidate_fingerprint text,
  computed_at timestamptz not null default now(),
  primary key (user_id, job_id)
);

create table if not exists public.company_profiles (
  id text primary key,
  name text not null unique,
  size text,
  industry text,
  tech_stack text[] not null default '{}',
  website text,
  last_enriched_at timestamptz not null default now()
);

create table if not exists public.ingestion_runs (
  id text primary key,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  sources jsonb not null default '[]'::jsonb,
  jobs_found integer not null default 0,
  jobs_new integer not null default 0,
  jobs_closed integer not null default 0,
  tinyfish_calls integer not null default 0,
  status text not null default 'running',
  method text,
  error text
);

create table if not exists public.custom_scan_requests (
  id text primary key,
  user_id text not null,
  query text not null,
  status text not null default 'queued',
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Resume versions and application review records
-- ---------------------------------------------------------------------------
create table if not exists public.resume_versions (
  id text primary key,
  job_id text not null,
  user_id text not null,
  pdf_url text not null,
  tailored_markdown text,
  change_log jsonb not null default '[]'::jsonb,
  cover_letter text,
  ats_score integer,
  ats_keywords_mapped text[] not null default '{}',
  ats_breakdown jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_resume_versions_owner_job
  on public.resume_versions (user_id, job_id, created_at desc);

create table if not exists public.applications (
  id text primary key,
  user_id text not null,
  job_id text not null,
  version_id text,
  status text not null default 'draft',
  form_data_json jsonb not null default '{}'::jsonb,
  edits_json jsonb,
  proof_url text,
  review_shot text,
  confirmation_id text,
  reapply_after timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, job_id)
);

create index if not exists idx_applications_owner_updated
  on public.applications (user_id, updated_at desc);
create index if not exists idx_applications_owner_job
  on public.applications (user_id, job_id);

create table if not exists public.approval_requests (
  id text primary key,
  application_id text not null references public.applications(id) on delete cascade,
  user_id text not null,
  decision text not null default 'pending',
  rejection_reason text,
  edits_json jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists idx_approval_requests_one_pending
  on public.approval_requests (application_id)
  where decision = 'pending';

create table if not exists public.application_events (
  id text primary key,
  application_id text not null references public.applications(id) on delete cascade,
  event text not null,
  meta jsonb not null default '{}'::jsonb,
  ts timestamptz not null default now()
);

create index if not exists idx_application_events_application_ts
  on public.application_events (application_id, ts);

create table if not exists public.follow_ups (
  id text primary key,
  application_id text not null references public.applications(id) on delete cascade,
  user_id text not null,
  scheduled_at timestamptz not null,
  status text not null default 'scheduled',
  notes text,
  created_at timestamptz not null default now()
);

create table if not exists public.notifications (
  id text primary key,
  user_id text not null,
  channel text not null default 'web',
  title text not null,
  message text not null,
  meta jsonb not null default '{}'::jsonb,
  read boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_notifications_owner_created
  on public.notifications (user_id, created_at desc);

create table if not exists public.demo_submissions (
  id text primary key,
  confirmation_id text not null unique,
  form_data jsonb not null,
  proof_url text,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Interview preparation and audit records
-- ---------------------------------------------------------------------------
create table if not exists public.emails_intake (
  id text primary key,
  user_id text not null,
  message_id text not null unique,
  raw_subject text,
  raw_body text,
  classified_type text,
  extracted_json jsonb not null default '{}'::jsonb,
  processed_at timestamptz not null default now()
);

create table if not exists public.interviews (
  id text primary key,
  application_id text references public.applications(id) on delete set null,
  user_id text not null,
  company text not null,
  round_number integer default 1,
  round_type text,
  scheduled_at timestamptz,
  interviewer_name text,
  format text,
  focus_areas text[] not null default '{}',
  created_at timestamptz not null default now()
);

create table if not exists public.study_plans (
  id text primary key,
  interview_id text not null references public.interviews(id) on delete cascade,
  user_id text not null,
  days_count integer not null default 3,
  dossier_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (interview_id)
);

create table if not exists public.study_tasks (
  id text primary key,
  plan_id text not null references public.study_plans(id) on delete cascade,
  day integer not null,
  title text not null,
  resource_url text,
  type text,
  duration_min integer not null default 30,
  done boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.offers (
  id text primary key,
  application_id text references public.applications(id) on delete set null,
  user_id text not null,
  company text not null,
  salary_text text,
  status text not null default 'open',
  created_at timestamptz not null default now()
);

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  action text not null,
  details jsonb not null default '{}'::jsonb,
  duration_ms integer,
  created_at timestamptz not null default now()
);

create table if not exists public.classifier_audit_logs (
  id text primary key,
  user_id text,
  message_id text not null,
  prompt_tokens integer not null default 0,
  completion_tokens integer not null default 0,
  model_used text not null,
  raw_response_snippet text,
  raw_llm_response_snippet text,
  method text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.research_audit_logs (
  id text primary key,
  interview_id text not null references public.interviews(id) on delete cascade,
  tinyfish_run_id text,
  prompt text,
  raw_response_snippet text,
  sources_queried text[] not null default '{}',
  duration_ms integer not null default 0,
  research_method text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.email_dispatch_logs (
  id text primary key,
  user_id text not null,
  application_id text not null references public.applications(id) on delete cascade,
  to_email text not null,
  subject text not null,
  body_preview text,
  status text not null,
  sent_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Privacy: candidate-owned records have RLS enabled and no direct client policies.
-- The application server verifies identity and uses its server-only service role.
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.preferences enable row level security;
alter table public.screening_answers enable row level security;
alter table public.integrations enable row level security;
alter table public.resumes enable row level security;
alter table public.job_matches enable row level security;
alter table public.audit_logs enable row level security;
alter table public.resume_versions enable row level security;
alter table public.applications enable row level security;
alter table public.approval_requests enable row level security;
alter table public.application_events enable row level security;
alter table public.follow_ups enable row level security;
alter table public.notifications enable row level security;
alter table public.demo_submissions enable row level security;
alter table public.emails_intake enable row level security;
alter table public.interviews enable row level security;
alter table public.study_plans enable row level security;
alter table public.study_tasks enable row level security;
alter table public.offers enable row level security;
alter table public.classifier_audit_logs enable row level security;
alter table public.research_audit_logs enable row level security;
alter table public.email_dispatch_logs enable row level security;
alter table public.job_matches_cache enable row level security;
alter table public.ingestion_runs enable row level security;
alter table public.custom_scan_requests enable row level security;

alter table public.jobs enable row level security;
alter table public.company_profiles enable row level security;

create policy careerpilot_public_read_jobs
  on public.jobs for select to anon, authenticated using (true);
create policy careerpilot_public_read_company_profiles
  on public.company_profiles for select to anon, authenticated using (true);

-- Private buckets; no client storage.objects policies are created.
insert into storage.buckets (id, name, public)
values
  ('resumes', 'resumes', false),
  ('tailored-resumes', 'tailored-resumes', false),
  ('proofs', 'proofs', false)
on conflict (id) do update set public = false;
