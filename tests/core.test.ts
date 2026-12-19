import { test } from "node:test";
import assert from "node:assert/strict";
import {
  emptyState,
  modes,
  matchJob,
  matchAll,
  composeResume,
  composeCoverLetter,
  isWeakCoverLetter,
  canonicalUrl,
  jobUrlIdentityKeys,
  urlsReferToSameJob,
  fingerprint,
  answerMemoryKey,
  answerMemoryLookup,
  applyTransition,
  rankDiscoverJobs,
  buildExternalJobSearchLinks,
  isAllowedGeminiModel,
  ALLOWED_GEMINI_MODELS,
  isAiProvider,
  isAllowedAiModel,
  modelsForProvider,
  structuredFromPlainText,
  plainTextFromStructured,
  applyBoldTerms,
  markdownFromStructured,
  tailorStudioResumeForJob,
  type Job,
  type Profile,
  type Application,
} from "@jobnester/core";
import {
  normalizePosting,
  locationEligibility,
  descriptionSimilarity,
  originalPostingUrl,
} from "../apps/worker/src/collectors.js";
import {
  isSpecificJobUrl,
} from "../apps/worker/src/original-posting.js";
import { resumeLayout, runText } from "../apps/api/src/documents/resume-layout.js";
import {
  careerBoardCandidates,
  greenhouseJobId,
  parseBoardUrl,
  parseSearchSource,
} from "../apps/api/src/boards/board-sources.js";
import {
  parseIndeedMosaic,
  parseJobrightDetail,
  parseJobrightJobs,
  parseJobrightTotal,
  parseLinkedInSearchHtml,
  parseLinkedInTotal,
  parseSimplyHiredJobPage,
  parseSimplyHiredJobs,
  parseSimplyHiredTotal,
} from "../apps/worker/src/aggregator-collect.js";
import { resolveCareerBoard } from "../apps/api/src/boards/career-resolve.js";
const profile: Profile = {
  ...emptyState().profile,
  name: "Test Engineer",
  headline: "Software Engineer",
  country: "Canada",
  skills: ["TypeScript", "React", "Node.js", "PostgreSQL", "APIs"],
  confirmed: true,
  evidence: [
    {
      id: "e1",
      company: "Real Employer",
      role: "Engineer",
      start: "2020",
      end: "Present",
      text: "Built TypeScript APIs with PostgreSQL.",
    },
  ],
};
const job: Job = {
  id: "j1",
  company: "Acme",
  title: "Senior Full-Stack Engineer",
  location: "Worldwide",
  remote: true,
  countries: [],
  worldwide: true,
  salary: "Not disclosed",
  salaryMin: null,
  employment: "Full-time",
  technologies: ["TypeScript", "React", "Node.js", "PostgreSQL", "APIs"],
  description:
    "Build software with TypeScript, React, Node.js, PostgreSQL, APIs.",
  url: "https://example.com/jobs/123",
  source: "greenhouse",
  sourceId: "123",
  postedAt: new Date().toISOString(),
  discoveredAt: new Date().toISOString(),
  active: true,
  viewed: false,
  hidden: false,
  matches: {},
};
test("eligibility never assumes a work country", () =>
  assert.equal(
    matchJob(job, { ...profile, country: "" }, modes[0]).eligibility,
    "Needs verification",
  ));
test("worldwide remote is eligible with a configured country", () =>
  assert.equal(matchJob(job, profile, modes[0]).eligibility, "Eligible"));
test("a high score does not override a country restriction", () => {
  const m = matchJob(
    { ...job, worldwide: false, countries: ["United States"] },
    profile,
    modes[0],
  );
  assert.ok(m.score > 80);
  assert.equal(m.eligibility, "Ineligible");
});
test("unknown eligibility stays unresolved", () =>
  assert.equal(
    matchJob({ ...job, worldwide: false }, profile, modes[0]).eligibility,
    "Needs verification",
  ));
test("country match is normalized", () =>
  assert.equal(
    matchJob(
      { ...job, worldwide: false, countries: ["Canada"] },
      { ...profile, country: "canada" },
      modes[0],
    ).eligibility,
    "Eligible",
  ));
test("career modes produce different rankings", () =>
  assert.ok(
    matchJob(job, profile, modes[0]).score >
      matchJob(job, profile, modes[1]).score,
  ));
test("tracking parameters merge but distinct requisitions survive", () => {
  assert.equal(
    canonicalUrl(
      "https://example.com/jobs/123/?utm_source=x&gh_src=foo&job=123#apply",
    ),
    "https://example.com/jobs/123/?job=123",
  );
  assert.notEqual(
    canonicalUrl("https://example.com/?id=1"),
    canonicalUrl("https://example.com/?id=2"),
  );
});
test("employer title and location fingerprints normalize punctuation", () =>
  assert.equal(
    fingerprint(job),
    fingerprint({
      ...job,
      company: "ACME",
      title: "Senior Full Stack Engineer",
    }),
  ));
test("CV generation requires reviewed evidence", () =>
  assert.throws(
    () => composeResume({ ...profile, confirmed: false }, job, modes[0]),
    /Review/,
  ));
test("generated claims come verbatim from verified evidence", () => {
  const cv = composeResume(profile, job, modes[0]);
  assert.ok(cv.content.includes(profile.evidence[0].text));
  assert.ok(cv.content.includes("Real Employer"));
  assert.ok(!cv.content.includes("increased revenue"));
  assert.deepEqual(cv.evidenceIds, ["e1"]);
  assert.match(cv.coverLetter, /Dear Hiring Team/);
  assert.ok(cv.coverLetter.includes(profile.evidence[0].text) || cv.coverLetter.includes("TypeScript"));
});
test("cover letters use resume evidence and reject contact-header dumps", () => {
  const weak = [
    "Dear Hiring Team,",
    "",
    "I am applying for Intermediate Backend Engineer (Python), AI Platform: Evaluations at GitLab.",
    "",
    "Intermediate Backend Engineer (Python), AI Platform: Evaluations",
    "",
    "Nigeria (UTC+1) | +1 (620) 690-4723 | itorophilip1998@gmail.com",
    "",
    "linkedin.com/in/mr-philip-1b2182225 | github.com/itorophilip1998 | philips-folio.vercel.app",
    "",
    "I would welcome a conversation about how this experience could support your team.",
    "",
    "Best regards,",
    "PHILIP E. ITORO",
  ].join("\n");
  assert.equal(
    isWeakCoverLetter(weak, {
      title: "Intermediate Backend Engineer (Python), AI Platform: Evaluations",
      company: "GitLab",
    }),
    true,
  );
  const letter = composeCoverLetter({
    name: "PHILIP E. ITORO",
    headline: "SENIOR FULL-STACK ENGINEER | CLOUD & PLATFORM ENGINEERING",
    skills: [],
    evidence: profile.evidence,
    resumeText: [
      "PHILIP E. ITORO",
      "Intermediate Backend Engineer (Python), AI Platform: Evaluations",
      "Nigeria (UTC+1) | +1 (620) 690-4723 | itorophilip1998@gmail.com",
      "linkedin.com/in/mr-philip-1b2182225 | github.com/itorophilip1998 | philips-folio.vercel.app",
      "CAREER PROFILE",
      "Senior Full-Stack Engineer with 8+ years of professional experience building scalable web and mobile applications, backend services and cloud-native platforms.",
      "PROFESSIONAL EXPERIENCE",
      "• Worked across NestJS/GraphQL, Prisma migrations, PostgreSQL, and FastAPI to connect mobile workflows with persistent backend and AI services.",
      "• Supported asynchronous AI inference using queued work and bounded thread-pool concurrency.",
      "• Designed and implemented REST APIs and backend services using Laravel, PHP, and Node.js.",
    ].join("\n"),
    job: {
      title: "Intermediate Backend Engineer (Python), AI Platform: Evaluations",
      company: "GitLab",
      description:
        "Build the Python systems GitLab uses to evaluate models. Maintain CEF Python service, pytest, APIs, and pipelines.",
    },
  });
  assert.match(letter, /GitLab/);
  assert.match(letter, /Python|FastAPI|PostgreSQL|backend/i);
  assert.doesNotMatch(letter, /linkedin\.com|itorophilip1998@gmail\.com|\+1 \(620\)/);
  assert.equal(
    letter
      .split("\n")
      .filter(
        (line) =>
          line.trim() ===
          "Intermediate Backend Engineer (Python), AI Platform: Evaluations",
      ).length,
    0,
  );
  assert.equal(
    isWeakCoverLetter(letter, {
      title: "Intermediate Backend Engineer (Python), AI Platform: Evaluations",
      company: "GitLab",
    }),
    false,
  );
});
test("CV generation rejects unverified evidence IDs", () =>
  assert.throws(
    () => composeResume(profile, job, modes[0], ["fabricated"]),
    /verified|evidence/i,
  ));
const app: Application = {
  id: "a1",
  jobId: "j1",
  stage: "Saved",
  resumeId: null,
  appliedAt: null,
  events: [],
  followUp: null,
};
test("applying requires an explicit submitted CV", () =>
  assert.throws(() => applyTransition(app, "Applied", null), /Select/));
test("submission records exact CV and timestamp; later changes preserve it", () => {
  const a = applyTransition(app, "Applied", "r1", "2026-11-14T00:00:00Z");
  const b = applyTransition(a, "Interviewing", null, "2026-11-15T00:00:00Z");
  assert.equal(b.resumeId, "r1");
  assert.equal(b.appliedAt, a.appliedAt);
  assert.equal(b.events.length, 2);
});
test("saving never creates a submitted date", () =>
  assert.equal(applyTransition(app, "Saved", null).appliedAt, null));
test("global advertising cannot bypass a US-only restriction", () => {
  assert.equal(
    locationEligibility(
      "Remote — US only",
      "Work from anywhere in the world",
      true,
    ).worldwide,
    false,
  );
});
test("location extraction identifies country restrictions", () =>
  assert.deepEqual(locationEligibility("Remote — US", "", true), {
    worldwide: false,
    countries: ["United States"],
  }));
test("remote status alone never means worldwide", () =>
  assert.equal(
    locationEligibility("Remote", "Distributed team", true).worldwide,
    false,
  ));
test("collector rejects irrelevant or unsafe postings", () => {
  const source = {
    id: "s",
    provider: "greenhouse" as const,
    board: "acme",
    company: "Acme",
    enabled: true,
    lastRun: null,
    lastError: null,
  };
  assert.equal(
    normalizePosting(
      source,
      {
        id: 1,
        title: "Barista",
        content: "Make coffee",
        location: { name: "Remote" },
        absolute_url: "https://example.com",
      },
      modes,
    ),
    null,
  );
  assert.equal(
    normalizePosting(
      source,
      {
        id: 2,
        title: "Software Engineer",
        content: "TypeScript",
        absolute_url: "javascript:alert(1)",
      },
      modes,
    ),
    null,
  );
});
test("normalizes Greenhouse, Lever, and Ashby feed shapes", () => {
  for (const provider of ["greenhouse", "lever", "ashby"] as const) {
    const source = {
      id: "s",
      provider,
      board: "acme",
      company: "Acme",
      enabled: true,
      lastRun: null,
      lastError: null,
    };
    const fields = {
      greenhouse: {
        id: 1,
        title: "Senior Software Engineer",
        content: "<p>TypeScript PostgreSQL APIs</p>",
        location: { name: "Remote — Worldwide" },
        absolute_url: "https://example.com/1",
      },
      lever: {
        id: 2,
        text: "Senior Software Engineer",
        descriptionPlain: "TypeScript PostgreSQL APIs",
        categories: { location: "Remote — Worldwide", commitment: "Full-time" },
        hostedUrl: "https://example.com/2",
      },
      ashby: {
        id: 3,
        title: "Senior Software Engineer",
        descriptionPlain: "TypeScript PostgreSQL APIs",
        location: "Worldwide",
        isRemote: true,
        jobUrl: "https://example.com/3",
      },
    };
    const j = normalizePosting(source, fields[provider], modes)!;
    assert.ok(j);
    assert.equal(j.worldwide, true);
    assert.ok(!j.description.includes("<p>"));
  }
});
test("career boards keep the original posting URL instead of the apply form", () => {
  const source = {
    id: "s",
    provider: "ashby" as const,
    board: "ramp",
    company: "Ramp",
    enabled: true,
    lastRun: null,
    lastError: null,
  };
  const ashby = normalizePosting(
    source,
    {
      id: "8fda0ec7-e19f-4407-94b8-e1d2cfabdff1",
      title: "Software Engineer, Backend",
      descriptionPlain: "TypeScript PostgreSQL APIs",
      location: "Remote",
      jobUrl:
        "https://jobs.ashbyhq.com/ramp/8fda0ec7-e19f-4407-94b8-e1d2cfabdff1",
      applyUrl:
        "https://jobs.ashbyhq.com/ramp/8fda0ec7-e19f-4407-94b8-e1d2cfabdff1/application",
    },
    modes,
  );
  assert.equal(
    ashby?.url,
    "https://jobs.ashbyhq.com/ramp/8fda0ec7-e19f-4407-94b8-e1d2cfabdff1",
  );
  const lever = normalizePosting(
    { ...source, provider: "lever", board: "palantir", company: "Palantir" },
    {
      id: "9aadca04-df88-4b46-95d8-c3b2628b30b0",
      text: "Backend Software Engineer",
      descriptionPlain: "TypeScript PostgreSQL APIs",
      hostedUrl:
        "https://jobs.lever.co/palantir/9aadca04-df88-4b46-95d8-c3b2628b30b0",
      applyUrl:
        "https://jobs.lever.co/palantir/9aadca04-df88-4b46-95d8-c3b2628b30b0/apply",
    },
    modes,
  );
  assert.equal(
    lever?.url,
    "https://jobs.lever.co/palantir/9aadca04-df88-4b46-95d8-c3b2628b30b0",
  );
  assert.equal(
    originalPostingUrl(
      "https://jobs.ashbyhq.com/linear/069c4628-88d7-4e4d-b393-c996fc7f3076/application",
    ),
    "https://jobs.ashbyhq.com/linear/069c4628-88d7-4e4d-b393-c996fc7f3076",
  );
  assert.equal(
    isSpecificJobUrl("https://jobs.dropbox.com/listing/8443107?gh_jid=8443107"),
    true,
  );
  assert.equal(isSpecificJobUrl("https://jobright.ai/"), false);
});
test("similarity is conservative for unrelated vacancies", () => {
  assert.equal(descriptionSimilarity("Build APIs", "Work retail"), 0);
  assert.equal(descriptionSimilarity(job.description, job.description), 1);
});
test("AI keyword does not match words like maintain", () => {
  const m = matchJob(
    {
      ...job,
      title: "Systems Maintainer",
      description: "Maintain websites and repair systems.",
      technologies: [],
    },
    profile,
    modes[2],
  );
  assert.equal(m.score, 0);
});
test("explicit US authorization gates a worldwide skills match", () =>
  assert.equal(
    matchJob(
      {
        ...job,
        description:
          job.description + " Must be authorized to work in the United States.",
      },
      { ...profile, usWorkAuthorized: false },
      modes[0],
    ).eligibility,
    "Ineligible",
  ));
test("configured weights affect the score", () =>
  assert.equal(
    matchJob(job, profile, {
      ...modes[0],
      weights: { skills: 0, title: 100, evidence: 0 },
    }).score,
    100,
  ));
test("submitted CV cannot be silently replaced", () =>
  assert.throws(
    () =>
      applyTransition(
        { ...app, appliedAt: new Date().toISOString(), resumeId: "original" },
        "Applied",
        "replacement",
      ),
    /cannot be replaced/,
  ));

test("DOCX inspection rejects oversized archive metadata before decompression", async () => {
  const { inspectDocx } = await import("../apps/api/src/documents/documents.js");
  const name = Buffer.from("word/document.xml");
  const archive = Buffer.alloc(46 + name.length + 22);
  archive.writeUInt32LE(0x02014b50, 0);
  archive.writeUInt32LE(21 * 1024 * 1024, 24);
  archive.writeUInt16LE(name.length, 28);
  name.copy(archive, 46);
  const footer = 46 + name.length;
  archive.writeUInt32LE(0x06054b50, footer);
  archive.writeUInt16LE(1, footer + 10);
  archive.writeUInt32LE(0, footer + 16);
  assert.throws(() => inspectDocx(archive), /too large/);
});

test("AI sales roles do not consume an engineering collection target", () => {
  const source = {
    id: "s",
    provider: "greenhouse" as const,
    board: "acme",
    company: "Acme",
    enabled: true,
    lastRun: null,
    lastError: null,
  };
  assert.equal(
    normalizePosting(
      source,
      {
        id: 1,
        title: "Account Executive, AI Sales",
        content: "AI software TypeScript APIs",
        location: { name: "Worldwide" },
        absolute_url: "https://example.com/sales",
      },
      modes,
    ),
    null,
  );
});
test("junior titles rank below an otherwise identical senior position", () =>
  assert.ok(
    matchJob(
      { ...job, title: "Junior Full-Stack Developer" },
      profile,
      modes[0],
    ).score < 50,
  ));
test("rankDiscoverJobs returns top remote matches and skips applied", () => {
  const remote = matchAll(
    { ...job, id: "r1", workplaceType: "remote", title: "Fullstack Engineer" },
    profile,
    modes,
  );
  const hybrid = matchAll(
    {
      ...job,
      id: "h1",
      workplaceType: "hybrid",
      remote: true,
      title: "Fullstack Engineer",
    },
    profile,
    modes,
  );
  const applied = matchAll(
    { ...job, id: "a1", workplaceType: "remote", title: "Fullstack Engineer" },
    profile,
    modes,
  );
  const ranked = rankDiscoverJobs([remote, hybrid, applied], {
    modeId: modes[0].id,
    workplace: "remote",
    title: "Fullstack Engineer",
    postedWithin: "any",
    appliedJobIds: new Set(["a1"]),
    limit: 10,
  });
  assert.ok(ranked.every((j) => j.id !== "a1"));
  assert.ok(ranked.some((j) => j.id === "r1"));
  assert.ok(ranked.some((j) => j.id === "h1"));
});
test("rankDiscoverJobs filters by postedWithin window", () => {
  const now = Date.parse("2026-12-01T12:00:00.000Z");
  const fresh = matchAll(
    {
      ...job,
      id: "fresh",
      title: "Fullstack Engineer",
      workplaceType: "remote",
      postedAt: new Date(now - 2 * 3600000).toISOString(),
    },
    profile,
    modes,
  );
  const stale = matchAll(
    {
      ...job,
      id: "stale",
      title: "Fullstack Engineer",
      workplaceType: "remote",
      postedAt: new Date(now - 10 * 86400000).toISOString(),
    },
    profile,
    modes,
  );
  const ranked = rankDiscoverJobs([fresh, stale], {
    modeId: modes[0].id,
    workplace: "remote",
    title: "Fullstack Engineer",
    postedWithin: "7d",
    limit: 10,
    now,
  });
  assert.deepEqual(
    ranked.map((j) => j.id),
    ["fresh"],
  );
});
test("buildExternalJobSearchLinks includes LinkedIn Indeed Jobright Fullstack", () => {
  const links = buildExternalJobSearchLinks({
    title: "Frontend Engineer",
    workplace: "remote",
    prompt: "React TypeScript",
  });
  assert.equal(links.length, 4);
  assert.ok(links.every((l) => /^https:\/\//.test(l.href)));
  assert.deepEqual(
    links.map((l) => l.label),
    ["LinkedIn", "Indeed", "Jobright", "Fullstack"],
  );
});
test("isAllowedGeminiModel allowlists supported Gemini models only", () => {
  assert.ok(isAllowedGeminiModel("gemini-2.0-flash"));
  assert.ok(ALLOWED_GEMINI_MODELS.includes("gemini-2.5-pro"));
  assert.equal(isAllowedGeminiModel("gpt-4o"), false);
  assert.equal(isAllowedGeminiModel(""), false);
});
test("multi-provider AI catalog exposes gemini openai anthropic models", () => {
  assert.ok(isAiProvider("openai"));
  assert.ok(isAllowedAiModel("openai", "gpt-4o-mini"));
  assert.ok(isAllowedAiModel("anthropic", "claude-3-5-haiku-latest"));
  assert.equal(isAllowedAiModel("gemini", "gpt-4o"), false);
  assert.ok(modelsForProvider("gemini").length >= 2);
});
test("structured resume helpers preserve sections and bold terms", () => {
  const doc = structuredFromPlainText(
    "Ada Lovelace\n\nSUMMARY\nBuilder of analytical engines.\n\nSKILLS\nMathematics, programming\n",
  );
  assert.equal(doc.title, "Ada Lovelace");
  assert.ok(doc.sections.some((s) => /summary/i.test(s.heading)));
  const bolded = applyBoldTerms(doc, ["Mathematics"]);
  const md = markdownFromStructured(bolded);
  assert.match(md, /\*\*Mathematics\*\*/);
  assert.match(
    markdownFromStructured(applyBoldTerms(bolded, ["analytical engines"])),
    /\*\*Mathematics\*\*/,
  );
  assert.match(plainTextFromStructured(bolded), /Mathematics/);
});
test("career URLs resolve to employer board candidates", () => {
  assert.deepEqual(
    careerBoardCandidates("https://jobs.dropbox.com/listing/8443107?gh_jid=8443107"),
    ["dropbox"],
  );
  assert.deepEqual(careerBoardCandidates("https://www.dropbox.jobs/en/jobs"), [
    "dropbox",
  ]);
  assert.equal(
    greenhouseJobId(
      "https://www.dropbox.jobs/en/jobs/apply/?id=8443107",
    ),
    "",
  );
  assert.equal(
    greenhouseJobId("https://jobs.dropbox.com/listing/8443107?gh_jid=8443107"),
    "8443107",
  );
  assert.equal(
    parseBoardUrl("https://boards.greenhouse.io/embed/job_board?for=dropbox")
      ?.board,
    "dropbox",
  );
  assert.deepEqual(
    careerBoardCandidates("https://www.linkedin.com/jobs/view/123"),
    [],
  );
  assert.deepEqual(parseSearchSource("https://jobright.ai/"), {
    company: "Jobright",
    provider: "jobright",
    board: "search",
  });
  assert.equal(parseSearchSource("linkedin.com")?.provider, "linkedin");
  assert.equal(
    parseSearchSource("https://www.indeed.com/jobs?q=backend+engineer")?.board,
    "backend-engineer",
  );
  assert.equal(parseSearchSource("https://glassdoor.com/Job"), null);
});
test("aggregator search parsers read public LinkedIn, Jobright, and Indeed cards", () => {
  const linkedin = parseLinkedInSearchHtml(`
    <div class="base-card" data-entity-urn="urn:li:jobPosting:4374147499">
      <a class="base-card__full-link" href="https://www.linkedin.com/jobs/view/senior-software-engineer-backend-core-at-read-ai-4374147499?position=1"></a>
      <h3 class="base-search-card__title">Senior Software Engineer - Backend (Core)</h3>
      <h4 class="base-search-card__subtitle">Read AI</h4>
      <span class="job-search-card__location">Seattle, WA</span>
      <time datetime="2026-12-15"></time>
    </div>
  `);
  assert.equal(linkedin[0]?.id, "4374147499");
  assert.equal(linkedin[0]?.company, "Read AI");
  assert.match(linkedin[0]?.url || "", /linkedin\.com\/jobs\/view\//);

  const jobright = parseJobrightJobs({
    props: {
      pageProps: {
        jobList: [
          {
            jobResult: {
              jobId: "6b268d1d6b78cb638370a069",
              jobTitle: "Senior Software Engineer, Backend",
              jobLocation: "Tempe, AZ",
              jobSummary: "Build backend services",
              workModel: "Hybrid",
              salaryDesc: "$158K/yr - $208K/yr",
              publishTime: "2026-12-19 13:56:45",
              url: "https://jobright.ai/jobs/info/6b268d1d6b78cb638370a069?utm_source=1014",
            },
            companyResult: { companyName: "Oscar Health" },
          },
        ],
      },
    },
  });
  assert.equal(jobright[0]?.company, "Oscar Health");
  assert.equal(
    jobright[0]?.url,
    "https://jobright.ai/jobs/info/6b268d1d6b78cb638370a069",
  );
  assert.equal(
    parseJobrightTotal({ props: { pageProps: { totalJobs: 5717 } } }),
    5717,
  );
  assert.equal(parseSimplyHiredTotal({ resultCount: 6814 }), 6814);
  assert.equal(
    parseLinkedInTotal(
      '<span class="results-context-header__job-count">11,000+</span>',
    ),
    11000,
  );

  const indeed = parseSimplyHiredJobs({
    props: {
      pageProps: {
        jobs: [
          {
            jobKey: "abc123",
            title: "Backend Software Engineer",
            company: "SDVI Corporation",
            location: "Sunnyvale, CA",
            snippet: "Build python backend services",
            salaryInfo: "$90,000 - $145,000 a year",
            remoteAttributes: ["Remote"],
            dateOnIndeed: 1794522179637,
          },
        ],
      },
    },
  });
  assert.equal(indeed[0]?.company, "SDVI Corporation");
  assert.equal(indeed[0]?.url, "https://www.simplyhired.com/job/abc123");
  const hiredPage = parseSimplyHiredJobPage({
    props: {
      pageProps: {
        jobKey: "abc123",
        jobTitle: "Backend Software Engineer",
        employerName: "SDVI Corporation",
        formattedLocation: "Sunnyvale, CA",
        jobDescriptionHtml:
          "<p>Build python backend services for media workflows.</p>",
      },
    },
  });
  assert.equal(hiredPage?.company, "SDVI Corporation");
  assert.match(hiredPage?.description || "", /python backend/);
  const jobrightDetail = parseJobrightDetail({
    props: {
      pageProps: {
        dataSource: {
          jobResult: {
            jobId: "6aecafde3967d67f6359e928",
            jobNlpTitle: "Staff Software Engineer, Fullstack",
            jobSummary: "Build fullstack account management tools.",
            coreResponsibilities: ["Ship TypeScript services"],
            workModel: "Hybrid",
          },
          companyResult: {
            companyName: "Affirm",
            companyURL: "https://www.affirm.com",
          },
        },
      },
    },
  });
  assert.equal(jobrightDetail?.company, "Affirm");
  assert.match(jobrightDetail?.description || "", /TypeScript services/);

  const mosaic = parseIndeedMosaic(
    `window.mosaic.providerData["mosaic-provider-jobcards"]={"metaData":{"mosaicProviderJobCardsModel":{"results":[{"jobkey":"jk1","title":"Backend Engineer","company":"GitLab","formattedLocation":"Remote","snippet":"APIs"}]}}};`,
  );
  assert.equal(mosaic[0]?.company, "GitLab");
});
test("aggregator postings keep the hiring company name", () => {
  const source = {
    id: "s",
    provider: "linkedin" as const,
    board: "search",
    company: "LinkedIn",
    enabled: true,
    lastRun: null,
    lastError: null,
  };
  const job = normalizePosting(
    source,
    {
      id: "4374147499",
      title: "Senior Software Engineer",
      company: "Read AI",
      description: "TypeScript PostgreSQL APIs",
      location: "Seattle, WA",
      absolute_url: "https://www.linkedin.com/jobs/view/4374147499",
    },
    modes,
  );
  assert.equal(job?.company, "Read AI");
  assert.equal(job?.source, "linkedin");
});
test("company careers URL probes the live Dropbox Greenhouse board", async () => {
  const resolved = await resolveCareerBoard(
    "https://jobs.dropbox.com/listing/8443107?gh_jid=8443107",
  );
  assert.ok(resolved);
  assert.equal(resolved?.sources[0]?.provider, "greenhouse");
  assert.equal(resolved?.sources[0]?.board, "dropbox");
});
test("answer memory reuses EEO and US work authorization answers", () => {
  assert.equal(answerMemoryKey("Gender"), "eeo_gender");
  assert.equal(answerMemoryKey("Please identify your race"), "eeo_race_ethnicity");
  assert.equal(answerMemoryKey("Veteran Status"), "eeo_veteran");
  assert.equal(
    answerMemoryKey("Are you currently authorized to work in the US?*"),
    "us_work_authorization",
  );
  const memory = [
    {
      key: "q_are_you_currently_authorized_to_work_in_the_us_are_you_currently_authorized_to_w",
      label:
        "are you currently authorized to work in the us?* are you currently authorized to work in t",
      value: "Yes",
      kind: "yesno" as const,
      updatedAt: "2026-12-19T00:00:00.000Z",
    },
    {
      key: "eeo_race_ethnicity",
      label: "race",
      value: "Black or African American",
      kind: "select" as const,
      updatedAt: "2026-12-19T00:00:00.000Z",
    },
  ];
  assert.equal(
    answerMemoryLookup(memory, "Are you currently authorized to work in the US?*"),
    "Yes",
  );
  assert.equal(
    answerMemoryLookup(memory, "Please identify your race"),
    "Black or African American",
  );
});
test("answer memory reuses GitHub, city, and pronoun answers", () => {
  assert.equal(answerMemoryKey("Please share your Github URL:"), "github");
  assert.equal(answerMemoryKey("GitHub"), "github");
  assert.equal(answerMemoryKey("Location (City)*"), "location_city");
  assert.equal(answerMemoryKey("Current location"), "location_city");
  assert.equal(answerMemoryKey("Pronouns"), "eeo_pronoun");
  assert.equal(
    answerMemoryKey(
      "Please add a link to an SDK, library, or tracking script you helped ship (GitHub, npm)",
    ).startsWith("q_"),
    true,
  );
  const memory = [
    {
      key: "q_github",
      label: "github",
      value: "https://github.com/itorophilip1998",
      kind: "text" as const,
      updatedAt: "2026-12-19T00:00:00.000Z",
    },
    {
      key: "q_location_city_location_city",
      label: "location (city)* location (city)*",
      value: "Port Harcourt, Rivers, Nigeria",
      kind: "text" as const,
      updatedAt: "2026-12-19T00:00:00.000Z",
    },
    {
      key: "eeo_pronoun",
      label: "pronouns",
      value: "He/him/his",
      kind: "select" as const,
      updatedAt: "2026-12-19T00:00:00.000Z",
    },
  ];
  assert.equal(
    answerMemoryLookup(memory, "Please share your Github URL:"),
    "https://github.com/itorophilip1998",
  );
  assert.equal(
    answerMemoryLookup(memory, "Location (City)*"),
    "Port Harcourt, Rivers, Nigeria",
  );
  assert.equal(answerMemoryLookup(memory, "Pronouns"), "He/him/his");
});
test("job URL identity matches Dropbox listing to apply form", () => {
  const listing =
    "https://jobs.dropbox.com/listing/8443107?gh_jid=8443107";
  const apply =
    "https://www.dropbox.jobs/en/jobs/apply/?id=8443107#cv-fields";
  assert.ok(jobUrlIdentityKeys(listing).includes("num:8443107"));
  assert.ok(jobUrlIdentityKeys(apply).includes("num:8443107"));
  assert.equal(urlsReferToSameJob(listing, apply), true);
  assert.equal(
    urlsReferToSameJob(
      listing,
      "https://www.dropbox.jobs/en/jobs/apply/?id=9999999",
    ),
    false,
  );
  assert.equal(
    urlsReferToSameJob(
      "https://job-boards.greenhouse.io/gitlab/jobs/1234567",
      "https://boards.greenhouse.io/gitlab/jobs/1234567",
    ),
    true,
  );
});
test("job URL identity matches Greenhouse embed apply links to Jobright and board posts", () => {
  const embed =
    "https://job-boards.greenhouse.io/embed/job_app?for=northbeam&token=4726569006&jr_id=6afdf506f170d82b3966fec2";
  const jobright = "https://jobright.ai/jobs/info/6afdf506f170d82b3966fec2";
  const posting = "https://job-boards.greenhouse.io/northbeam/jobs/4726569006";
  assert.ok(jobUrlIdentityKeys(embed).includes("num:4726569006"));
  assert.ok(jobUrlIdentityKeys(embed).includes("slug:6afdf506f170d82b3966fec2"));
  assert.equal(urlsReferToSameJob(embed, jobright), true);
  assert.equal(urlsReferToSameJob(embed, posting), true);
  assert.equal(
    urlsReferToSameJob(
      embed,
      "https://jobright.ai/jobs/info/aaaaaaaaaaaaaaaaaaaaaaaa",
    ),
    false,
  );
  assert.equal(
    urlsReferToSameJob(
      embed,
      "https://job-boards.greenhouse.io/embed/job_app?for=northbeam&token=1111111111",
    ),
    false,
  );
  assert.equal(isSpecificJobUrl(embed), true);
});

test("PDF resume layout removes imported page labels and preserves list numbering and emphasis", () => {
  const doc = structuredFromPlainText(
    "Ada Lovelace | Engineer 1\nAda Lovelace\nEngineering Lead\nPROFESSIONAL EXPERIENCE\n" +
      "Engineer | Jan 2024 - Present\nExample Company | Remote\n1. Built a Node.js API\n" +
      "-- 1 of 2 --\nAda Lovelace | Engineer 2\nPROFESSIONAL EXPERIENCE (CONTINUED)\n" +
      "Engineer | Continued\nExample Company\n2) Reduced latency\nwith caching.",
  );
  const blocks = resumeLayout(applyBoldTerms(doc, ["Node.js"]));
  assert.deepEqual(blocks.map((block) => [block.kind, runText(block.runs)]), [
    ["title", "ADA LOVELACE"],
    ["subtitle", "ENGINEERING LEAD"],
    ["heading", "PROFESSIONAL EXPERIENCE"],
    ["role", "Engineer"],
    ["employer", "Example Company | Remote"],
    ["list", "Built a Node.js API"],
    ["list", "Reduced latency with caching."],
  ]);
  assert.equal(
    blocks.find((block) => block.kind === "role")?.right,
    "Jan 2024 - Present",
  );
  assert.deepEqual(blocks.slice(-2).map((block) => block.marker), ["1.", "2)"]);
  assert.ok(blocks[5].runs.some((run) => run.bold && run.text === "Node.js"));
});
test("PDF resume layout splits career headings and inline role dates", () => {
  const doc = structuredFromPlainText(
    [
      "Philip E. Itoro",
      "Senior Backend Engineer",
      "CAREER PROFILE Senior Full-Stack Engineer with 8+ years of experience.",
      "improved costs by 20%. AREAS OF EXPERTISE",
      "Frontend: React, TypeScript",
      "PROFESSIONAL EXPERIENCE",
      "Senior Full-Stack Engineer Apr 2025 – Present AI-Worx | Remote | Full-Time",
      "• Built realtime APIs. Lead Engineer Dec 2024 – Apr 2025 AR-Worx | Remote | Contract",
      "• Shipped workflows.",
      "Philip E. Itoro | Full-Stack Engineering 1",
    ].join("\n"),
  );
  const blocks = resumeLayout(doc);
  const kinds = blocks.map((b) => [b.kind, runText(b.runs), b.right || ""]);
  assert.ok(kinds.some(([k, t]) => k === "heading" && /CAREER PROFILE/i.test(t)));
  assert.ok(kinds.some(([k, t]) => k === "heading" && /AREAS OF EXPERTISE/i.test(t)));
  assert.ok(kinds.some(([k, t]) => k === "heading" && /PROFESSIONAL EXPERIENCE/i.test(t)));
  const roles = blocks.filter((b) => b.kind === "role");
  assert.equal(roles.length, 2);
  assert.equal(roles[0]?.right, "Apr 2025 – Present");
  assert.match(runText(roles[0]!.runs), /Senior Full-Stack Engineer/);
  assert.equal(roles[1]?.right, "Dec 2024 – Apr 2025");
  assert.ok(blocks.some((b) => b.kind === "employer" && /AI-Worx/i.test(runText(b.runs))));
  assert.ok(!blocks.some((b) => /Full-Stack Engineering 1/i.test(runText(b.runs))));
});
test("emptyState includes resume library fields", () => {
  const s = emptyState();
  assert.ok(Array.isArray(s.resumeLibrary));
  assert.ok(Array.isArray(s.studioDrafts));
});

test("job-specific Studio tailoring ranks source bullets and ignores unsupported suggested claims", () => {
  const source = structuredFromPlainText(
    [
      "Ada Lovelace",
      "Software Engineer",
      "SKILLS",
      "PostgreSQL and Docker",
      "ATS focus: AWS",
      "EXPERIENCE",
      "Backend Engineer | Jan 2020 - Present",
      "Example Company | Remote",
      "• Maintained Docker images",
      "• Optimized PostgreSQL queries",
      "Senior Engineer | Jan 2017 - Jan 2020",
      "Prior Company | Remote",
      "1. Planned an infrastructure upgrade",
      "2. Created PostgreSQL dashboards",
    ].join("\n"),
  );
  const suggested = structuredFromPlainText(
    "Ada Lovelace\nEXPERIENCE\nBackend Engineer | Jan 2020 - Present\n" +
      "• Operated AWS across production\n• Optimized PostgreSQL queries",
  );
  const result = tailorStudioResumeForJob(
    source,
    {
      title: "Backend Engineer",
      description:
        "Backend Engineer needed for PostgreSQL and AWS. Manage production data services.",
    },
    suggested,
  );
  assert.match(result.plainText, /^Ada Lovelace\nBackend Engineer\n/);
  assert.match(
    result.plainText,
    /Backend Engineer \| Jan 2020 - Present\nExample Company \| Remote\n• Optimized PostgreSQL queries\n• Maintained Docker images/,
  );
  assert.match(
    result.plainText,
    /1\. Planned an infrastructure upgrade\n2\. Created PostgreSQL dashboards/,
  );
  // Suggested unsupported bullet must not be copied; AWS may be woven into skills.
  assert.doesNotMatch(result.plainText, /Operated AWS across production/);
  assert.match(result.plainText, /AWS/);
  assert.match(markdownFromStructured(result.structured), /\*\*PostgreSQL\*\*/);
});

test("Studio tailoring maps JD title onto header even without exact experience match", () => {
  const source = structuredFromPlainText(
    [
      "Ada Lovelace",
      "Software Engineer",
      "TECHNICAL SKILLS",
      "TypeScript, React, Node.js",
      "EXPERIENCE",
      "Software Engineer | Jan 2021 - Present",
      "Acme | Remote",
      "• Shipped TypeScript APIs",
      "Full-Stack Developer | Jan 2018 - Dec 2020",
      "Prior Co | Hybrid",
      "• Built React dashboards",
    ].join("\n"),
  );
  const result = tailorStudioResumeForJob(source, {
    title: "Senior Full-Stack Engineer",
    description:
      "Senior Full-Stack Engineer with TypeScript, React, Node.js, and AWS Lambda.",
  });
  assert.match(result.plainText, /^Ada Lovelace\nSenior Full-Stack Engineer\n/);
  assert.match(
    result.plainText,
    /Senior Full-Stack Engineer \| Jan 2021 - Present/,
  );
  assert.match(
    result.plainText,
    /Senior Full-Stack Engineer \| Jan 2018 - Dec 2020/,
  );
  assert.match(result.plainText, /Lambda|AWS/i);
});
