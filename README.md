# CareerPilot AI

CareerPilot is a career workspace for discovering relevant roles, tailoring resumes from source material, organizing application drafts, and preparing for interviews.

## Current capabilities

- **Profile and resume:** Save candidate details, parse PDF/DOCX resumes, and review source-grounded changes before downloading a tailored PDF.
- **Job matching:** Match a parsed resume against available listings and show source/provenance labels. Sample listings are identified as sample data; unknown dates and compensation are not invented.
- **Application management:** Save drafts, review changes, and track workspace activity. The current application flow does not submit to employer websites or confirm a real submission.
- **Interview preparation:** Organize interview records and general preparation materials. No inbox is read unless an inbox provider is separately configured.
- **Follow-ups:** Prepare reviewable text drafts. Email is not sent.

## Storage and integrations

- **Supabase:** The app uses Supabase only when `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, and the server-only `SUPABASE_SERVICE_ROLE_KEY` are configured. Without them, development uses process-local memory for profiles, structured resume data, applications, and tailored PDFs; that data is cleared when the server restarts. Original resume uploads are not retained. Never expose service-role keys through `NEXT_PUBLIC_*` variables.
- **Schema and storage cleanup:** `supabase-schema.sql` has not been applied to a live project, and `scripts/purge-legacy-resume-objects.mjs` has not been run. Review the target project and migration contents before applying either operation.
- **Job providers:** The existing optional TinyFish integration remains available through the server-side `TINYFISH_API_KEY`. Without it, development uses clearly identified sample listings. Keep provider credentials server-side and out of source files.
- **Employer, inbox, and messaging connections:** Employer portal submission, Gmail inbox reading, outbound email, WhatsApp, and Telegram are not currently enabled.

## Run locally

Requirements: Node.js and npm.

```bash
npm ci
cp .env.example .env.local
npm run dev -- --hostname 0.0.0.0
```

Open `http://localhost:4000`. In a development environment without Supabase credentials, use **Open Workspace**. This creates a private local session; records remain in server memory and are cleared on restart. Application records are drafts only.

Add secrets to `.env.local` or a deployment secret manager, never to source files. Only configure integrations you intend the server to call.

## Verification

```bash
npx tsc --noEmit --pretty false
git diff --check
npm run build
```

`GET /api/verify?mode=memory` exercises the in-memory application flows and may create test records. Do not run it against a live database without reviewing the checks first.
