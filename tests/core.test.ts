import { test } from "node:test";
import assert from "node:assert/strict";
import {
  emptyState,
  modes,
  matchJob,
  matchAll,
  composeResume,
  canonicalUrl,
  jobUrlIdentityKeys,
  urlsReferToSameJob,
  fingerprint,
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
} from "../apps/worker/src/collectors.js";
import { resumeLayout, runText } from "../apps/api/src/documents/resume-layout.js";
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
