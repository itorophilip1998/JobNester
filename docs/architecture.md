# Architecture and API

See [features.md](./features.md) for the full product feature catalog.

## Components

- **apps/web**: Next.js App Router. Feature folders under `app/features/*` (Master CV studio in `features/cv`), shell in `app/workspace/WorkspaceShell.tsx`, shared UI in `app/ui/primitives.tsx`. TipTap powers rich Master CV fields. `NEXT_PUBLIC_API_URL` selects live API; absence selects the labeled demo.
- **apps/api**: Modular NestJS REST API (Clerk owner login, Gmail send+read, LinkedIn OpenID, documents, portfolio, Master CV export, project URL clip, CV chat, applications).
- **apps/ai**: Modular Python/FastAPI service (Gemini). Owns `GEMINI_API_KEY`; internal bearer auth only.
- **apps/worker**: BullMQ job discovery, compose/send, Gmail sync, contact notifications, scheduling.
- **packages/core**: shared types, Master CV text, portfolio defaults (incl. education), deterministic scoring/composition helpers.
- **prisma**: PostgreSQL schema/migrations.

## Nest API module map

```text
apps/api/src/
  main.ts                 bootstrap (CORS, rate limit, owner gate)
  app.module.ts
  config/                 env + origins
  common/                 prisma, queue, security
  documents/              pdf, gmail-mime, docx, portfolio-import, contact-email, project-clip
  ai/                     ai-client (HTTP to Python)
  modules/
    workspace/            AppService (actions + state + CV-fit refresh)
    health/ state/ actions/ tasks/
    resumes/ portfolio/ assets/ interview/ integrations/ auth/
```

## Python AI module map

```text
apps/ai/app/
  main.py                 FastAPI app + routers
  config.py deps.py
  routers/                health, resumes, applications, interviews, portfolio, cv, jobs
  services/               gemini, evidence, resume_compose, email_compose, portfolio_parse, interview, cv_chat, job_fit
  schemas/                request/response models
```

## Interfaces

All private endpoints require the allowlisted Clerk JWT session. Mutations require the configured WEB_ORIGIN. Responses containing private information use `Cache-Control: no-store`. Frontend requests include credentials.

| Endpoint                                                      | Purpose                                    |
| ------------------------------------------------------------- | ------------------------------------------ |
| GET /api/health                                               | Process liveness                           |
| /sign-in and /sign-up (Next.js)                               | Clerk authentication UI                    |
| GET /api/state                                                | Single-owner workspace snapshot            |
| POST /api/actions/:action                                     | Validated business action                  |
| GET /api/tasks/:id                                            | Background task status/progress            |
| POST /api/resume/import                                       | Extract PDF/DOCX/TXT text for owner review |
| GET /api/resumes/:id/download?format=pdf\|docx&kind=cv\|cover | Versioned CV or cover letter               |
| GET /api/portfolio/master-cv                                  | Standard Master CV PDF export              |
| POST /api/portfolio/from-cv                                   | CV upload → structured Master CV draft     |
| POST /api/projects/clip                                       | Safe OG/meta clip for project URLs         |
| POST /api/cv/chat                                             | Structured Master CV chat patches          |
| POST /api/assets/upload                                       | Private S3 media upload                    |
| GET /api/assets/:id                                           | Owner-only signed asset redirect           |
| GET /api/interview/:jobId                                     | Role-specific practice kit                 |
| GET /api/integrations/gmail/connect\|callback                 | Gmail read + send authorization            |
| GET /api/integrations/linkedin/connect\|callback              | Basic LinkedIn identity authorization      |
| GET /api/public/portfolio                                     | Published public snapshot only             |
| GET /api/public/resume                                        | Explicitly selected approved CV            |
| GET /api/public/assets/:id                                    | Published media only                       |
| POST /api/public/contact                                      | Rate-limited inquiry ingestion             |

Action bodies are validated in the workspace service. Actions include `profile.save`, `mode.save`, `settings.save`, `source.add`, `source.toggle`, `scan`, `discovery.search`, `discovery.save`, `job.import`, `job.save`, `job.hide`, `job.view`, `job.apply`, `jobs.refit`, `application.update`, `application.reapply`, `application.compose`, `application.send`, `resume.generate`, `resume.batch`, `resume.ready`, `portfolio.save`, `portfolio.publish`, `portfolio.unpublish`, `portfolio.contact-settings`, `recruiter.save`, `recruiter.delete`, `gmail.sync`, `gmail.link`, `gmail.disconnect`, `linkedin.import`, and `linkedin.disconnect`.

Example asynchronous request:

```http
POST /api/actions/resume.generate
Content-Type: application/json
Origin: https://app.yourdomain.com

{"jobId":"<canonical-job-id>","modeId":"fullstack"}
```

Returns `{ "taskId": "..." }`. Batch generation accepts `{ "jobIds": ["..."], "modeId": "fullstack" }` and returns task IDs. At most 20 CV tasks can be outstanding. Task states are queued, running, completed, or failed. The UI polls every 15 seconds. Scans/Gmail use one outstanding task per type, enforced under database locks.

## Data flow

1. A configured employer board is fetched through its fixed official API hostname with response size/time limits and no redirects.
2. Collectors normalize role, technology, salary, location, and source details. Unknown country eligibility is preserved.
3. Sightings merge on source ID/canonical URL. Cross-provider descriptions merge only when employer/title/location agree and content similarity is very high. Distinct source requisitions remain distinct for genuine reposts.
4. Discover Jobs requires a Master Resume, then `discovery.search` / `discovery.rank` filter by title, workplace, and posted-date window, rank by CV fit / keyword score, and return at most 10 unapplied jobs. The Discover UI shows a staged loading overlay and only mounts results after Search. Deep links to LinkedIn, Indeed, Jobright, and Fullstack sit under results. `job.apply` opens the employer link client-side and marks Applied so the role leaves Discover permanently.
5. The owner reviews jobs and queues CVs. NestJS may hold an owner Gemini API key sealed on `Integration` (`provider: "gemini"`) and injects `apiKey` + allowlisted `model` into each internal AI request; Python prefers those overrides, else env `GEMINI_API_KEY` / `GEMINI_MODEL`. `/api/state` returns `aiConfigured` only — never the raw key. Resume versions remain immutable after generation.
6. Opening an employer link records activity. Explicit confirmation selects the submitted CV and timestamps the application. Reapplication archives the prior association in its timeline before starting again.
7. Gmail imports recruitment thread headers/snippets, labels likely categories, and leaves ambiguous application association to the owner. It never changes an application stage automatically.
8. Portfolio publication copies a validated draft to a separate public JSON snapshot. Public endpoints never return the owner profile, integrations, inbox, job search, or private documents.

## Limits and recovery

Collectors rotate through relevant candidates using a persisted per-source cursor and distribute each scan's target across enabled sources. Collection count differs from new unique count. Retries are idempotent through database constraints and task-linked resume versions. A failed task surfaces in workspace notifications. Scheduled scans require a work country and respect the configured local time; missed scans run when the worker next checks after that time. Manual scans allow recovery after a failed scheduled run.

Country extraction is deliberately conservative and based on explicit listing metadata, not an inference that all remote roles are international. It is an assistance tool, not verification of an employer's legal hiring arrangements. Manual imports remain Needs verification.

The current single-owner snapshot is capped at 5,000 jobs, 100 threads, 200 inquiries, and 30 recent tasks. Move to cursor-paginated list endpoints before scaling this beyond personal use.

## Centralized runtime

`npm start` from either project directory runs `scripts/services.mjs`. Docker Compose builds six separately managed services: web (Next.js), api (NestJS), ai (Python/FastAPI), worker, PostgreSQL, and Redis. Health dependencies ensure the database, queue, and Python service are ready before NestJS starts; the worker and web wait for API health. The launcher initializes missing secrets locally without overwriting existing values. Stop/restart/status/logs use the same centralized launcher and never delete database volumes.

The worker calls `POST /v1/resumes/generate` with `{profile, job, mode, useAi, apiKey?, model?}` and validates `{content, coverLetter, evidenceIds, method}`. It reserves budget in PostgreSQL before authorizing a provider request. NestJS proxies interview preparation to `POST /v1/interviews/prepare`. Both endpoints require `Authorization: Bearer <AI_SERVICE_TOKEN>`. `GET /health` returns readiness and whether an allowed LLM model is configured via env, never credentials. Owner Settings can save a sealed Gemini key and model; `aiRequest` merges those overrides into every AI payload. Python rejects unreviewed profiles and unsupported model-selected evidence IDs.
