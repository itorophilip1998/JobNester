# JobNester feature catalog

Product contract for the single-owner Docker stack.

## A. Authentication and ownership

- Clerk sign-in / sign-up with branded appearance
- Protected private routes (`/`, `/jobs`, `/applications`, `/settings`, `/portfolio/edit`, `/portfolio/preview`)
- API JWT verification; owner allowlist via `OWNER_EMAIL` or `CLERK_OWNER_USER_ID`
- Singleton owner profile bound to the authorized Clerk user
- Public portfolio/contact routes remain unauthenticated

## B. Master CV (source of truth)

- TipTap Master CV studio: Identity, Summary, Experience, Education, Projects, Certifications, Skills, Portfolio look
- CV upload (PDF/DOCX/TXT) → Gemini-assisted draft with deterministic fallback; hydrates the studio
- Education section: school, degree, field, dates, location, highlights
- Project URL clip (`POST /api/projects/clip`) fills title, description, image from Open Graph/meta
- CV chat assistant (`POST /api/cv/chat` → `/v1/cv/chat`): structured patches only; never invents career facts
- Export Master CV PDF (`GET /api/portfolio/master-cv`)
- Saving Master CV syncs skills + experience into the matching profile and rematches jobs

## C. Portfolio (one only)

- Thin publish layer over Master CV + designer (Studio/Editorial, accent, motion, section order/visibility including education)
- Private assets (local or S3); draft save; auth-only preview; publish/unpublish
- Public `/portfolio` link with work, about, education, resume, certifications, contact
- Optional public approved CV; contact form → SMTP/Resend

## D. Profile, modes, settings

- Master profile + evidence library (kept in sync from Master CV)
- Four editable career modes (titles, keywords, weights)
- Daily target (10–500, Discover uses 10), scan schedule, AI budget
- **AI engine:** provider (**Gemini** / OpenAI / Anthropic) → allowlisted model → optional owner API key (`ai.credentials.save` / `clear`); key sealed with `TOKEN_ENCRYPTION_KEY` on `Integration` provider `llm`; `/api/state` exposes only `aiConfigured` (never the key)
- Greenhouse / Lever / Ashby sources; Gmail and LinkedIn connections

## E. Discover Jobs (crawl → clean → choose → save)

- Calm search form: resume chip, title dropdown, posted-date window, workplace, requirements notes, **Find matching jobs**
- Paste Jobright, LinkedIn, or Indeed (or a company careers / Greenhouse / Lever / Ashby URL) to add that source and fetch matching jobs immediately
- Job links stay on the original posting, and Discover fetches the real job description from that posting or the employer ATS board
- `discovery.crawl` live-fetches Greenhouse / Lever / Ashby boards plus LinkedIn, Indeed, and Jobright search sources (seeds starter boards if none), cleans/dedupes, ranks by title/workplace/`postedAt`/CV fit, and returns a **preview table** without writing to the DB
- Results appear **only after** crawl returns matches, sorted by match; table: select, title, company, JD, email, Apply, fit + reason
- **Save & generate resumes** saves selected rows into Jobs + **Applications (Saved)** and starts tailored CV generation in one click
- After a tailored resume is generated or edited, JobNester recalculates that job’s CV fit from the new resume text and Discover refreshes the match %
- Deep-link shortcuts still open LinkedIn, Indeed, Jobright, and Fullstack; Discover can also search LinkedIn, Indeed, and Jobright from a pasted URL
- Full-viewport staged loading overlay during crawl/clean/preview
- Title presets: Fullstack / DevOps and Cloud/Platform / AI and ML / Mobile / Software / Frontend / Backend / Other…
- Posted window: Any / 24h / 3d / **7d** / 30d

## F. Applications and Gmail apply

- Stages: Saved → Applied → Interviewing → Assessment → Offer → Rejected → Withdrawn
- Compose email (batch ≤20) via Gemini or templates; editable draft
- Blank company email → show job link; paste recipient to send
- Gmail send with PDF résumé + cover letter; send status + audit

## G. Résumés / documents

- Single/batch job-tailored generation; immutable versions; ready gate
- PDF/DOCX export (Playwright HTML→PDF with pdfkit fallback); TXT in demo
- Standard Master CV export independent of job-tailored versions

## G2. Resume Studio (library + JD enrich + share)

- Sidebar **Resume Studio** with multi-resume library; one **default** (also used by Discover)
- Upload in Studio or select an existing library resume
- Scrape a public JD URL (`studio.jd.scrape`, SSRF-safe) or paste JD text
- Structure-preserving enrich (`POST /v1/resumes/enrich`): only add/lightly edit inside the selected resume’s style; optional bold terms
- Publish share link: `GET /api/public/studio/:token` (PDF); draft download with inline bold
- Recruiter nav item removed (CRUD still unused in API)

## G3. Chrome apply autofill + opt-in AI apply

- Manifest V3 extension in `apps/extension` (load unpacked; see that README)
- Reuses the Clerk session from the JobNester web app in the same browser profile (bridge, `__session` cookie, and background refresh) so apply pages stay signed in
- `GET /api/extension/autofill?url=` returns profile, job, cover letter, answer memory, and best Studio draft; PDF via existing studio download
- Adapters: Greenhouse, Lever, Ashby + generic heuristic filler; resume file upload via `DataTransfer`
- Click **Apply** from Discover/Applications hands the draft off; the ATS banner appears immediately and autofills because Apply was the explicit user action
- Opening a Greenhouse embed / apply URL manually (including `token` and Jobright `jr_id`) matches the saved job, generates a tailored resume when none exists, and autofills when the extension popup or apply banner loads
- After submit, confirm **Applied**, then **Next** opens the next ready job in the same tab
- Download PDF, Revamp ATS, and edit-note remain available under More — without returning to Studio
- Default: never auto-submits. Review the filled form, then submit yourself
- **AI apply** (Settings): `off` | `assist` | `autonomous`
  - Assist: fill + auto-advance after you submit / Mark Applied
  - Autonomous: fill and click Submit only when no required fields remain; pauses on captcha / leftovers
  - Ranked queue via `autoApply.buildQueue` (min score + daily cap)
  - Answer memory stores reusable replies (including voluntary EEO self-ID) keyed for fast autofill
- After Submit/Apply click or thank-you URL, confirm prompt marks the job **Applied** (`extension.markApplied`); manual Mark Applied on banner/popup
- `EXTENSION_ORIGINS` allowlists `chrome-extension://…` for CORS and mutating POSTs
- Discover / Applications show an “Apply with extension” hint when the bridge is present

## H. Integrations

- Gmail OAuth (read + send); thread sync and manual job linking
- LinkedIn OpenID: name + verified email only
- Indeed: manual import only

## I. Interview prep

- Role kit (questions, coding, system design, outline); Gemini or fallback

## J. Inbox, inquiries

- Gmail inbox categories; portfolio inquiry list/delivery
- Recruiter UI removed from sidebar

## K. AI (Python / multi-provider)

- `/health`, `/v1/resumes/generate`, `/v1/resumes/enrich`, `/v1/applications/compose`, `/v1/interviews/prepare`, `/v1/portfolio/from-cv`, `/v1/cv/chat`, `/v1/jobs/fit`, `/v1/jobs/search-intent`
- Internal bearer token; budget ledger; never invent career claims

## L. Demo vs live + ops

- Demo when `NEXT_PUBLIC_API_URL` unset
- `./scripts/start.sh` Docker stack: web, api, ai, worker, postgres, redis

## Out of scope

Multi-user/multi-portfolio, unsupervised mass auto-apply without opt-in/caps, guessing recruiter emails, Rust rewrite, free-form conversational career coaching (CV chat is limited to structured Master CV patches), Chrome Web Store publishing pipeline.
