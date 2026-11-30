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
- Greenhouse / Lever / Ashby sources; Gmail and LinkedIn connections

## E. Discover Jobs (resume-gated matcher)

- Master Resume upload required before Search; saved to profile + Master CV and reused everywhere
- Search composer: job title (default **Full Stack Engineer**), workplace (**Remote** / Hybrid / Onsite), large requirements chat prompt
- `discovery.search` → optional board scan + `/v1/jobs/search-intent` + CV-fit ranking → **top 10** unapplied matches
- Job cards show fit %, workplace, and employer **Apply** link; Apply opens the listing and marks Applied so the job never reappears in Discover
- Collectors set `workplaceType`; keyword + Gemini CV-fit (`/v1/jobs/fit`) power ranking
- Manual import still available from job detail flows; Save / Hide remain secondary actions

## F. Applications and Gmail apply

- Stages: Saved → Applied → Interviewing → Assessment → Offer → Rejected → Withdrawn
- Compose email (batch ≤20) via Gemini or templates; editable draft
- Blank company email → show job link; paste recipient to send
- Gmail send with PDF résumé + cover letter; send status + audit

## G. Résumés / documents

- Single/batch job-tailored generation; immutable versions; ready gate
- PDF/DOCX export (Playwright HTML→PDF with pdfkit fallback); TXT in demo
- Standard Master CV export independent of job-tailored versions

## H. Integrations

- Gmail OAuth (read + send); thread sync and manual job linking
- LinkedIn OpenID: name + verified email only
- Indeed: manual import only

## I. Interview prep

- Role kit (questions, coding, system design, outline); Gemini or fallback

## J. Recruiters, inbox, inquiries

- Recruiter CRUD; Gmail inbox categories; portfolio inquiry list/delivery

## K. AI (Python / Gemini)

- `/health`, `/v1/resumes/generate`, `/v1/applications/compose`, `/v1/interviews/prepare`, `/v1/portfolio/from-cv`, `/v1/cv/chat`, `/v1/jobs/fit`, `/v1/jobs/search-intent`
- Internal bearer token; budget ledger; never invent career claims

## L. Demo vs live + ops

- Demo when `NEXT_PUBLIC_API_URL` unset
- `./start.sh` Docker stack: web, api, ai, worker, postgres, redis

## Out of scope

Multi-user/multi-portfolio, LinkedIn/Indeed scraping, ATS auto-submit, guessing recruiter emails, Rust rewrite, free-form conversational career coaching (CV chat is limited to structured Master CV patches).
