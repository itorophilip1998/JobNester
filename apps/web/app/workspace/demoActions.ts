"use client";
import {
  type AppState,
  type Job,
  type ResumeLibraryItem,
  type StudioBatchItem,
  tailorStudioResumeForJob,
  composeResume,
  applyTransition,
  canonicalUrl,
  matchAll,
  structuredFromPlainText,
  plainTextFromStructured,
  applyBoldTerms,
  scoreAtsFit,
  extractAtsKeywords,
  weaveAtsKeywords,
  ensureAtsCoverage,
} from "@jobnester/core";

const DEMO_AI_SOURCES: {
  company: string;
  provider: "greenhouse" | "lever" | "ashby" | "linkedin" | "indeed" | "jobright";
  board: string;
}[] = [
  { company: "Datadog", provider: "greenhouse", board: "datadog" },
  { company: "Figma", provider: "greenhouse", board: "figma" },
  { company: "OpenAI", provider: "ashby", board: "openai" },
  { company: "Ramp", provider: "ashby", board: "ramp" },
  { company: "Cursor", provider: "ashby", board: "cursor" },
  { company: "Spotify", provider: "lever", board: "spotify" },
  { company: "Netflix", provider: "lever", board: "netflix" },
  { company: "Plaid", provider: "greenhouse", board: "plaid" },
  { company: "Retool", provider: "ashby", board: "retool" },
  { company: "Atlassian", provider: "lever", board: "atlassian" },
  { company: "GitLab", provider: "greenhouse", board: "gitlab" },
  { company: "Canva", provider: "lever", board: "canva" },
];

function humanizeDemoBoard(slug: string) {
  if (slug.toLowerCase() === "accenturefederalservices")
    return "Accenture Federal Services";
  return slug.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function parseDemoBoardUrl(raw: string): {
  company: string;
  provider: "greenhouse" | "lever" | "ashby" | "linkedin" | "indeed" | "jobright";
  board: string;
} | null {
  const text = (raw || "").trim();
  if (!text) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    const path = url.pathname.replace(/\/+$/, "");
    let m =
      /(?:job-)?boards\.greenhouse\.io$/i.test(host) &&
      path.match(/^\/([a-zA-Z0-9_-]+)/);
    if (m)
      return {
        company: humanizeDemoBoard(m[1]),
        provider: "greenhouse",
        board: m[1],
      };
    m = /jobs\.lever\.co$/i.test(host) && path.match(/^\/([a-zA-Z0-9_-]+)/);
    if (m)
      return {
        company: humanizeDemoBoard(m[1]),
        provider: "lever",
        board: m[1],
      };
    m = /jobs\.ashbyhq\.com$/i.test(host) && path.match(/^\/([a-zA-Z0-9_-]+)/);
    if (m)
      return {
        company: humanizeDemoBoard(m[1]),
        provider: "ashby",
        board: m[1],
      };
    if (/(^|\.)linkedin\.com$/i.test(host))
      return { company: "LinkedIn", provider: "linkedin", board: "search" };
    if (/(^|\.)indeed\.com$/i.test(host) || /(^|\.)simplyhired\.com$/i.test(host))
      return { company: "Indeed", provider: "indeed", board: "search" };
    if (/(^|\.)jobright\.ai$/i.test(host))
      return { company: "Jobright", provider: "jobright", board: "search" };
    const labels = host.split(".").filter(
      (part) =>
        part &&
        !/^(www|www2|jobs|job|careers|career|boards|apply|com|io|ai|co|uk|net|org)$/i.test(
          part,
        ),
    );
    if (labels[0] && !/(linkedin|indeed|jobright|glassdoor)/i.test(host)) {
      return {
        company: humanizeDemoBoard(labels[0]),
        provider: "greenhouse",
        board: labels[0].replace(/[^a-zA-Z0-9_-]/g, ""),
      };
    }
  } catch {
    return null;
  }
  return null;
}

function resolveDemoUrl(raw: string): {
  sources: {
    company: string;
    provider: "greenhouse" | "lever" | "ashby" | "linkedin" | "indeed" | "jobright";
    board: string;
  }[];
  note: string;
  method: string;
} {
  const parsed = parseDemoBoardUrl(raw);
  if (parsed)
    return {
      sources: [parsed],
      note:
        parsed.provider === "linkedin" ||
        parsed.provider === "indeed" ||
        parsed.provider === "jobright"
          ? `Added ${parsed.company}. Search uses your Discover title and fetches matching jobs.`
          : `Detected ${parsed.provider} board “${parsed.board}”.`,
      method: "parsed",
    };
  const host = (() => {
    try {
      return new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`)
        .hostname.replace(/^www\./, "")
        .toLowerCase();
    } catch {
      return "";
    }
  })();
  if (/(provn\.co|glassdoor\.com)/i.test(host)) {
    const brand = humanizeDemoBoard(host.split(".")[0] || "that site");
    return {
      sources: [],
      note:
        `Recognized ${brand} from the URL — JobNester can’t crawl ${brand} job feeds. ` +
        "Paste LinkedIn, Indeed, Jobright, or the company’s Greenhouse, Lever, or Ashby apply link instead.",
      method: "unsupported",
    };
  }
  if (host) {
    const guess = host.split(".")[0].replace(/[^a-zA-Z0-9_-]/g, "");
    if (guess)
      return {
        sources: [
          {
            company: humanizeDemoBoard(guess),
            provider: "greenhouse",
            board: guess,
          },
        ],
        note: `Guessed Greenhouse board “${guess}” from the site.`,
        method: "suggested",
      };
  }
  return { sources: [], note: "Could not resolve that URL.", method: "error" };
}

type BatchDemoState = AppState & { __studioBatchSource?: ResumeLibraryItem };

function upsertDemoDiscoveryJob(n: AppState, row: Job, now: string) {
  const url = canonicalUrl(row.url);
  const existing = n.jobs.find((j) => canonicalUrl(j.url) === url);
  if (existing) return existing;
  const job = matchAll(
    {
      id: crypto.randomUUID(),
      company: row.company,
      title: row.title,
      location: row.location || "Not specified",
      remote: !!row.remote,
      workplaceType: row.workplaceType,
      countries: row.countries || [],
      worldwide: !!row.worldwide,
      salary: row.salary || "Not disclosed",
      salaryMin: row.salaryMin ?? null,
      employment: row.employment || "Not specified",
      technologies: row.technologies || [],
      description: row.description,
      url,
      contactEmail: row.contactEmail || null,
      source: row.source || "Demo",
      sourceId: row.sourceId || crypto.randomUUID(),
      postedAt: row.postedAt || now,
      discoveredAt: now,
      active: true,
      viewed: false,
      hidden: false,
      matches: {},
    },
    n.profile,
    n.modes,
  );
  n.jobs.unshift(job);
  return job;
}

function createDemoBatchDraft(s: AppState, source: ResumeLibraryItem, job: Job, now: string) {
  const tailored = tailorStudioResumeForJob(source.structured, job);
  const id = crypto.randomUUID();
  s.studioDrafts.unshift({
    id,
    jobId: job.id,
    libraryResumeId: source.id,
    name: `${job.company} · ${job.title}`,
    jdUrl: job.url,
    jdText: job.description,
    structured: tailored.structured,
    plainText: tailored.plainText,
    boldTerms: tailored.boldTerms,
    shareToken: null,
    publishedAt: null,
    createdAt: now,
    updatedAt: now,
  });
  applyDemoResumeFit(s, job, tailored.plainText);
  return id;
}

function applyDemoResumeFit(s: AppState, job: Job, resumeText: string) {
  const stored = s.jobs.find((row) => row.id === job.id);
  if (!stored) return;
  const ats = scoreAtsFit(
    resumeText,
    `${stored.title}\n${stored.company}\n${stored.description}`,
  );
  const matches = { ...stored.matches };
  for (const mode of s.modes) {
    const base = matches[mode.id] || {
      score: 0,
      eligibility: "Needs verification" as const,
      reasons: [],
      gaps: [],
    };
    matches[mode.id] = {
      ...base,
      cvFit: {
        score: ats.score,
        reasons: ats.matched.length
          ? [`Tailored resume covers ${ats.matched.slice(0, 6).join(", ")}.`]
          : ["Limited keyword overlap with the tailored resume."],
        gaps: ats.missing.slice(0, 6),
        strengths: ats.matched.slice(0, 5),
        method: "demo",
      },
    };
  }
  stored.matches = matches;
}

function demoAction(s: AppState, action: string, d: any): AppState {
  const n = structuredClone(s);
  const now = new Date().toISOString();
  if (action === "profile.save") {
    n.profile = d;
    n.jobs = n.jobs.map((j) => matchAll(j, n.profile, n.modes));
  }
  if (action === "mode.save") {
    n.modes = n.modes.map((m) => (m.id === d.id ? d : m));
    n.jobs = n.jobs.map((j) => matchAll(j, n.profile, n.modes));
  }
  if (action === "job.save" && !n.applications.some((a) => a.jobId === d.id))
    n.applications.push({
      id: crypto.randomUUID(),
      jobId: d.id,
      stage: "Saved",
      resumeId: null,
      appliedAt: null,
      createdAt: now,
      followUp: null,
      events: [
        { id: crypto.randomUUID(), type: "saved", at: now, note: "Job saved" },
      ],
    });
  if (action === "job.hide")
    n.jobs = n.jobs.map((j) =>
      j.id === d.id ? { ...j, hidden: !j.hidden } : j,
    );
  if (action === "job.view") {
    n.jobs = n.jobs.map((j) => (j.id === d.id ? { ...j, viewed: true } : j));
    const a = n.applications.find((a) => a.jobId === d.id);
    if (a)
      a.events.push({
        id: crypto.randomUUID(),
        type: "opened",
        at: now,
        note: "Opened employer application page. Submission not confirmed.",
      });
  }
  if (action === "job.apply") {
    n.jobs = n.jobs.map((j) => (j.id === d.id ? { ...j, viewed: true } : j));
    const existing = n.applications.find((a) => a.jobId === d.id);
    if (existing) {
      existing.stage = "Applied";
      existing.appliedAt = existing.appliedAt || now;
      existing.events.push({
        id: crypto.randomUUID(),
        type: "applied",
        at: now,
        note: "Applied via Discover (employer application link).",
      });
    } else {
      n.applications.push({
        id: crypto.randomUUID(),
        jobId: d.id,
        stage: "Applied",
        resumeId: null,
        appliedAt: now,
        followUp: null,
        events: [
          {
            id: crypto.randomUUID(),
            type: "applied",
            at: now,
            note: "Applied via Discover (employer application link).",
          },
        ],
      });
    }
  }
  if (action === "discovery.save") {
    n.settings = {
      ...n.settings,
      discoveryTitle: d.title,
      discoveryWorkplace: d.workplace,
      discoveryPrompt: d.prompt || "",
      discoveryPostedWithin: d.postedWithin || "7d",
      ...(d.masterResume !== undefined
        ? { masterResume: d.masterResume }
        : {}),
    };
  }
  if (action === "discovery.search") {
    n.settings = {
      ...n.settings,
      dailyTarget: Math.min(10, Math.max(1, Number(d.dailyTarget) || 10)),
      discoveryTitle: d.title,
      discoveryWorkplace: d.workplace,
      discoveryPrompt: d.prompt || "",
      discoveryPostedWithin: d.postedWithin || "7d",
    };
    // Ranking returned by WorkspaceShell act() wrapper in demo mode.
  }
  if (action === "job.import") {
    const url = canonicalUrl(d.url);
    if (n.jobs.some((j) => canonicalUrl(j.url) === url))
      throw Error("This link is already in your workspace.");
    n.jobs.unshift(
      matchAll(
        {
          id: crypto.randomUUID(),
          company: d.company,
          title: d.title,
          location: d.location || "Not specified",
          remote: true,
          countries: [],
          worldwide: false,
          salary: "Not disclosed",
          salaryMin: null,
          employment: "Not specified",
          technologies: [],
          description: d.description,
          url,
          source: "Manual",
          sourceId: crypto.randomUUID(),
          postedAt: now,
          discoveredAt: now,
          active: true,
          viewed: false,
          hidden: false,
          matches: {},
        },
        n.profile,
        n.modes,
      ),
    );
    const imported = n.jobs[0];
    if (imported && !n.applications.some((a) => a.jobId === imported.id))
      n.applications.push({
        id: crypto.randomUUID(),
        jobId: imported.id,
        stage: "Saved",
        resumeId: null,
        appliedAt: null,
        createdAt: now,
        followUp: null,
        events: [
          {
            id: crypto.randomUUID(),
            type: "saved",
            at: now,
            note: "Saved from a manual job import",
          },
        ],
      });
  }
  if (action === "application.log") {
    const url = canonicalUrl(d.url);
    const appliedAt = d.appliedAt || now;
    let job = n.jobs.find((j) => canonicalUrl(j.url) === url);
    if (!job) {
      job = matchAll(
        {
          id: crypto.randomUUID(),
          company: d.company,
          title: d.title,
          location: d.location || "Not specified",
          remote: false,
          countries: [],
          worldwide: false,
          salary: "Not disclosed",
          salaryMin: null,
          employment: "Not specified",
          technologies: [],
          description: `${d.title} at ${d.company}. Logged from a manual application.`,
          url,
          source: "Manual",
          sourceId: crypto.randomUUID(),
          postedAt: now,
          discoveredAt: now,
          active: true,
          viewed: true,
          hidden: false,
          matches: {},
        },
        n.profile,
        n.modes,
      );
      n.jobs.unshift(job);
    }
    const existing = n.applications.find((a) => a.jobId === job.id);
    if (existing) {
      existing.stage = "Applied";
      existing.appliedAt = existing.appliedAt || appliedAt;
      existing.events.push({
        id: crypto.randomUUID(),
        type: "applied",
        at: now,
        note: "Logged from a manual application",
      });
    } else {
      n.applications.push({
        id: crypto.randomUUID(),
        jobId: job.id,
        stage: "Applied",
        resumeId: null,
        appliedAt,
        createdAt: now,
        followUp: null,
        events: [
          {
            id: crypto.randomUUID(),
            type: "applied",
            at: appliedAt,
            note: "Logged from a manual application",
          },
        ],
      });
    }
  }
  if (action === "application.update") {
    const i = n.applications.findIndex((a) => a.id === d.id);
    if (i < 0) throw Error("Application not found.");
    if (
      d.stage === "Applied" &&
      !n.resumes.some(
        (r) =>
          r.id === d.resumeId && r.ready && r.jobId === n.applications[i].jobId,
      )
    )
      throw Error("Review a CV for this job before confirming submission.");
    n.applications[i] = applyTransition(n.applications[i], d.stage, d.resumeId);
    n.applications[i].followUp = d.followUp || null;
    if (d.contactEmail !== undefined)
      n.applications[i].contactEmail = d.contactEmail || null;
    if (d.emailDraft) {
      n.applications[i].emailDraft = d.emailDraft;
      if (n.applications[i].sendStatus !== "sent")
        n.applications[i].sendStatus = "drafted";
    }
  }
  if (action === "application.reapply") {
    const a = n.applications.find((a) => a.id === d.id);
    if (!a?.appliedAt) throw Error("No previous submission to reapply from.");
    a.events.push({
      id: crypto.randomUUID(),
      type: "reapplication",
      at: now,
      note: `Deliberate reapplication started. Previous submission: ${a.appliedAt}; submitted CV: ${a.resumeId || "not recorded"}.`,
    });
    a.stage = "Saved";
    a.appliedAt = null;
    a.resumeId = null;
    a.followUp = null;
  }
  if (action === "resume.batch") {
    for (const jobId of [...new Set(d.jobIds)] as string[]) {
      const j = n.jobs.find((j) => j.id === jobId),
        m = n.modes.find((m) => m.id === d.modeId);
      if (!j || !m) throw Error("Job or mode not found.");
      n.resumes.unshift({
        id: crypto.randomUUID(),
        jobId,
        modeId: m.id,
        name: `${j.company} — ${m.short}`,
        createdAt: now,
        ready: false,
        ...composeResume(n.profile, j, m),
      });
    }
  }
  if (action === "resume.generate") {
    const j = n.jobs.find((j) => j.id === d.jobId),
      m = n.modes.find((m) => m.id === d.modeId);
    if (!j || !m) throw Error("Select a job and career mode.");
    const content = composeResume(n.profile, j, m);
    n.resumes.unshift({
      id: crypto.randomUUID(),
      jobId: j.id,
      modeId: m.id,
      name: `${j.company} — ${m.short}`,
      createdAt: now,
      ready: false,
      ...content,
    });
  }
  if (action === "resume.ready")
    n.resumes = n.resumes.map((r) =>
      r.id === d.id ? { ...r, ready: true } : r,
    );
  if (action === "portfolio.contact-settings") n.contactRecipient = d.email;
  if (action === "portfolio.unpublish") {
    n.portfolio.published = false;
    localStorage.removeItem("jobnester-published-demo");
    localStorage.setItem("jobnester-unpublished-demo", "true");
  }
  if (action === "portfolio.save") {
    n.portfolio = d;
    const evidence = (d.experience || [])
      .filter((e: { company?: string; role?: string }) => e.company && e.role)
      .map(
        (e: {
          id: string;
          company: string;
          role: string;
          start: string;
          end: string;
          text: string;
        }) => ({
          ...e,
          text: e.text?.trim() || `${e.role} at ${e.company}`,
        }),
      );
    if (d.skills?.length) n.profile.skills = d.skills;
    if (evidence.length) {
      n.profile.evidence = evidence;
      n.profile.confirmed = true;
    }
    if (d.name) n.profile.name = d.name;
    if (d.headline) n.profile.headline = d.headline;
    n.jobs = n.jobs.map((j) => matchAll(j, n.profile, n.modes));
  }
  if (action === "jobs.refit") {
    n.jobs = n.jobs.map((j) => {
      const matches = { ...j.matches };
      for (const mode of n.modes) {
        const base = matches[mode.id] || {
          score: 0,
          eligibility: "Needs verification" as const,
          reasons: [],
          gaps: [],
        };
        matches[mode.id] = {
          ...base,
          cvFit: {
            score: base.score,
            reasons: ["Demo CV fit mirrors skill match."],
            gaps: base.gaps,
            strengths: n.profile.skills.slice(0, 5),
            method: "demo",
          },
        };
      }
      return { ...j, matches };
    });
  }
  if (action === "portfolio.publish") {
    n.portfolio.published = true;
    localStorage.removeItem("jobnester-unpublished-demo");
    localStorage.setItem(
      "jobnester-published-demo",
      JSON.stringify(n.portfolio),
    );
  }
  if (action === "settings.save") n.settings = d;
  if (action === "discovery.keep") {
    for (const row of (d.jobs || []) as any[]) {
      const job = upsertDemoDiscoveryJob(n, row, now);
      if (n.applications.some((entry) => entry.jobId === job.id)) continue;
      n.applications.push({
        id: crypto.randomUUID(),
        jobId: job.id,
        stage: "Saved",
        resumeId: null,
        appliedAt: null,
        createdAt: now,
        followUp: null,
        contactEmail: job.contactEmail || null,
        events: [
          {
            id: crypto.randomUUID(),
            type: "saved",
            at: now,
            note: "Saved from Discover crawl",
          },
        ],
      });
    }
  }
  if (action === "studio.batch.start" && n.studioBatch?.id !== d.requestId) {
    const source = n.resumeLibrary.find((resume) => resume.id === d.libraryResumeId);
    if (!source || source.plainText.trim().length < 80) throw Error("Choose a library resume with readable text.");
    const items: StudioBatchItem[] = [];
    const seen = new Set<string>();
    for (const row of d.jobs) {
      const stored = upsertDemoDiscoveryJob(n, row, now);
      if (seen.has(stored.id)) continue;
      seen.add(stored.id);
      const job: Job = { ...stored, title: row.title, company: row.company, description: row.description };
      const existing = !d.regenerate && n.studioDrafts.find((draft) => draft.jobId === job.id);
      const draftId = existing ? existing.id :
        job.description.trim().length >= 80 ? createDemoBatchDraft(n, source, job, now) : null;
      items.push({
        id: crypto.randomUUID(),
        job,
        status: draftId ? "ready" : "needs-description",
        message: draftId ? "" : "Paste the full job description to generate a resume.",
        draftId,
        saved: n.applications.some((application) => application.jobId === job.id),
      });
    }
    n.studioBatch = { id: d.requestId, libraryResumeId: source.id, items };
    (n as BatchDemoState).__studioBatchSource = source;
  }
  if (action === "studio.batch.retry") {
    const item = n.studioBatch?.items.find((row) => row.id === d.itemId);
    const source = (n as BatchDemoState).__studioBatchSource;
    if (!item || !source) throw Error("Resume batch item not found.");
    const description = d.description?.trim() || item.job.description;
    if (description.trim().length < 80) throw Error("Paste the full job description.");
    item.job = { ...item.job, description };
    item.draftId = createDemoBatchDraft(n, source, item.job, now);
    item.status = "ready";
    item.message = "";
  }
  if (action === "discovery.keep" && n.studioBatch) {
    for (const item of n.studioBatch.items)
      item.saved = n.applications.some((application) => application.jobId === item.job.id);
  }
  if (action === "ai.credentials.save") {
    n.settings = {
      ...n.settings,
      aiProvider: d.provider || n.settings.aiProvider || "gemini",
      aiModel: d.model || n.settings.aiModel,
      ...(d.provider === "gemini" || (!d.provider && d.model)
        ? { geminiModel: d.model }
        : {}),
    };
    localStorage.setItem("jobnester-demo-ai-configured", "1");
    n.aiConfigured = true;
  }
  if (action === "ai.credentials.clear") {
    localStorage.removeItem("jobnester-demo-ai-configured");
    n.aiConfigured = false;
  }
  if (action === "source.resolve" || action === "source.add") {
    const url = String(d.url || d.board || "").trim();
    const parsed = parseDemoBoardUrl(url);
    let specs = parsed
      ? [parsed]
      : resolveDemoUrl(url).sources;
    if (action === "source.add" && d.provider && d.board && !url) {
      specs = [
        {
          company: String(d.company || d.board),
          provider: d.provider,
          board: String(d.board),
        },
      ];
    }
    if (action === "source.resolve") {
      const resolved = parsed
        ? {
            sources: specs,
            note: `Detected ${specs[0].provider} board “${specs[0].board}”.`,
            method: "parsed",
          }
        : resolveDemoUrl(url);
      (n as any).__lastSourceResolve = resolved;
    } else {
      const added: typeof specs = [];
      const savedRows: {
        id: string;
        company: string;
        provider: string;
        board: string;
        enabled: boolean;
      }[] = [];
      for (const source of specs) {
        const existing = n.sources.find(
          (s) =>
            s.provider === source.provider &&
            s.board.toLowerCase() === source.board.toLowerCase(),
        );
        if (existing) {
          existing.enabled = true;
          if (d.company) existing.company = String(d.company).trim() || existing.company;
          savedRows.push({
            id: existing.id,
            company: existing.company,
            provider: existing.provider,
            board: existing.board,
            enabled: existing.enabled,
          });
          continue;
        }
        const row = {
          id: crypto.randomUUID(),
          company: String(d.company || "").trim() || source.company,
          provider: source.provider,
          board: source.board,
          enabled: true,
          lastRun: null,
          lastError: null,
        };
        n.sources.push(row);
        added.push(source);
        savedRows.push({
          id: row.id,
          company: row.company,
          provider: row.provider,
          board: row.board,
          enabled: row.enabled,
        });
      }
      const resolvedMeta = parsed
        ? {
            note: `Detected ${specs[0]?.provider} board “${specs[0]?.board}”.`,
            method: "parsed",
          }
        : resolveDemoUrl(url);
      (n as any).__lastSourceAdd = {
        added,
        count: added.length || savedRows.length,
        note: resolvedMeta.note,
        method: parsed ? "parsed" : resolvedMeta.method,
        sources: savedRows,
      };
    }
  }
  if (action === "source.suggest") {
    const have = new Set(
      n.sources.map((s) => `${s.provider}:${s.board}`.toLowerCase()),
    );
    const pool = DEMO_AI_SOURCES.filter(
      (s) => !have.has(`${s.provider}:${s.board}`.toLowerCase()),
    ).slice(0, d.count || 10);
    for (const source of pool) {
      n.sources.push({
        ...source,
        id: crypto.randomUUID(),
        enabled: true,
        lastRun: null,
        lastError: null,
      });
    }
    (n as any).__lastSourceSuggest = { added: pool, count: pool.length };
  }
  if (action === "source.toggle")
    n.sources = n.sources.map((x) =>
      x.id === d.id ? { ...x, enabled: !x.enabled } : x,
    );
  if (action === "recruiter.save") {
    if (d.id) n.recruiters = n.recruiters.map((r) => (r.id === d.id ? d : r));
    else n.recruiters.push({ ...d, id: crypto.randomUUID() });
  }
  if (action === "recruiter.delete")
    n.recruiters = n.recruiters.filter((r) => r.id !== d.id);
  if (action === "application.compose") {
    const mode = n.modes.find((m) => m.id === d.modeId) || n.modes[0];
    for (const jobId of d.jobIds as string[]) {
      const j = n.jobs.find((job) => job.id === jobId);
      if (!j) continue;
      let resume = n.resumes.find((r) => r.jobId === jobId && r.ready);
      if (!resume && mode) {
        const content = composeResume(n.profile, j, mode);
        resume = {
          id: crypto.randomUUID(),
          jobId,
          modeId: mode.id,
          name: `${j.company} — ${mode.short}`,
          createdAt: now,
          ready: true,
          ...content,
        };
        n.resumes.unshift(resume);
      }
      const draft = {
        subject: `Application: ${j.title} — ${n.profile.name || "Candidate"}`,
        body: `Hello ${j.company} hiring team,\n\nI am applying for ${j.title}. Please find my résumé and cover letter attached.\n\nBest regards,\n${n.profile.name || "Candidate"}`,
        coverLetter: resume?.coverLetter || `Dear Hiring Team,\n\nI am applying for ${j.title} at ${j.company}.\n\nBest regards,\n${n.profile.name || "Candidate"}`,
      };
      const existing = n.applications.find((a) => a.jobId === jobId);
      if (existing) {
        existing.emailDraft = draft;
        existing.contactEmail = j.contactEmail || existing.contactEmail || null;
        existing.sendStatus = "drafted";
        existing.resumeId = resume?.id || existing.resumeId;
        existing.events.push({
          id: crypto.randomUUID(),
          type: "compose",
          at: now,
          note: "Application email drafted (demo)",
        });
      } else {
        n.applications.push({
          id: crypto.randomUUID(),
          jobId,
          stage: "Saved",
          resumeId: resume?.id || null,
          appliedAt: null,
          followUp: null,
          contactEmail: j.contactEmail || null,
          emailDraft: draft,
          sendStatus: "drafted",
          events: [
            {
              id: crypto.randomUUID(),
              type: "compose",
              at: now,
              note: "Application email drafted (demo)",
            },
          ],
        });
      }
    }
  }
  if (action === "application.send") {
    throw Error(
      "Sending via Gmail is available in the live app after connecting Gmail with send permission.",
    );
  }
  if (action === "resumeLibrary.create") {
    if (!n.resumeLibrary) n.resumeLibrary = [];
    const makeDefault = !!d.makeDefault || n.resumeLibrary.length === 0;
    if (makeDefault)
      n.resumeLibrary = n.resumeLibrary.map((r) => ({ ...r, isDefault: false }));
    const structured = structuredFromPlainText(d.plainText);
    const item = {
      id: crypto.randomUUID(),
      name: d.name,
      sourceUrl: d.sourceUrl || "",
      plainText: d.plainText,
      structured,
      isDefault: makeDefault,
      createdAt: now,
      updatedAt: now,
    };
    n.resumeLibrary.unshift(item);
    if (makeDefault)
      n.settings.masterResume = {
        url: item.sourceUrl,
        name: item.name,
        uploadedAt: now,
      };
    (n as any).__lastLibraryItem = item;
  }
  if (action === "resumeLibrary.setDefault") {
    n.resumeLibrary = (n.resumeLibrary || []).map((r) => ({
      ...r,
      isDefault: r.id === d.id,
    }));
    const item = n.resumeLibrary.find((r) => r.id === d.id);
    if (item)
      n.settings.masterResume = {
        url: item.sourceUrl,
        name: item.name,
        uploadedAt: now,
      };
  }
  if (action === "resumeLibrary.delete") {
    const wasDefault = n.resumeLibrary?.find((r) => r.id === d.id)?.isDefault;
    n.resumeLibrary = (n.resumeLibrary || []).filter((r) => r.id !== d.id);
    if (wasDefault && n.resumeLibrary[0]) {
      n.resumeLibrary[0].isDefault = true;
      n.settings.masterResume = {
        url: n.resumeLibrary[0].sourceUrl,
        name: n.resumeLibrary[0].name,
        uploadedAt: now,
      };
    } else if (!n.resumeLibrary.length) n.settings.masterResume = null;
  }
  if (action === "studio.jd.scrape") {
    (n as any).__lastScrape = {
      url: d.url,
      title: "Demo role",
      company: "Demo Co",
      description:
        "We are hiring a strong engineer. Must have TypeScript, React, Node, and system design experience. Remote-friendly IC role with ownership of product delivery.",
    };
  }
  if (action === "studio.enrich") {
    if (!n.studioDrafts) n.studioDrafts = [];
    const library = (n.resumeLibrary || []).find(
      (r) => r.id === d.libraryResumeId,
    );
    if (!library) throw Error("Select a library resume first.");
    const jdText =
      d.jdText ||
      "We need TypeScript, React, and Node experience for a senior product engineering role.";
    const keywords = extractAtsKeywords(jdText);
    const emphasis = Array.from(
      new Map(
        [...(d.boldTerms || []), ...keywords]
          .map((t) => String(t).trim())
          .filter(Boolean)
          .map((t) => [t.toLowerCase(), t] as const),
      ).values(),
    );
    let structured = applyBoldTerms(library.structured, emphasis);
    let plainText = plainTextFromStructured(structured);
    let atsFit = scoreAtsFit(plainText, jdText, keywords);
    if (atsFit.score < 90 && atsFit.missing.length) {
      structured = applyBoldTerms(
        weaveAtsKeywords(structured, atsFit.missing),
        emphasis,
      );
      plainText = plainTextFromStructured(structured);
      atsFit = scoreAtsFit(plainText, jdText, keywords);
    }
    const jdTitle =
      emphasis.find((t) =>
        /\b(engineer|developer|architect|manager|designer|scientist|analyst)\b/i.test(
          t,
        ),
      ) ||
      jdText
        .split(/\n/)
        .map((l: string) => l.trim())
        .find(
          (l: string) =>
            l.length > 3 &&
            l.length < 120 &&
            /\b(engineer|developer|architect|manager|designer|scientist|analyst)\b/i.test(
              l,
            ),
        ) ||
      "Software Engineer";
    const tailored = tailorStudioResumeForJob(
      structured,
      { title: jdTitle, description: jdText },
      structured,
    );
    structured = tailored.structured;
    plainText = tailored.plainText;
    atsFit = tailored.atsFit;
    const covered = ensureAtsCoverage(structured, jdText, keywords);
    if (covered.changed) {
      structured = covered.structured;
      plainText = covered.plainText;
      atsFit = covered.atsFit;
    }
    const matchedJob = n.jobs.find(
      (job) => d.jdUrl && canonicalUrl(job.url) === canonicalUrl(d.jdUrl),
    );
    const draft = {
      id: crypto.randomUUID(),
      jobId: matchedJob?.id || null,
      libraryResumeId: library.id,
      name: `${library.name} · tailored`,
      jdUrl: d.jdUrl || "",
      jdText,
      boldTerms: emphasis,
      plainText,
      structured,
      shareToken: null,
      publishedAt: null,
      shareUrl: null,
      createdAt: now,
      updatedAt: now,
    };
    n.studioDrafts.unshift(draft);
    if (matchedJob) applyDemoResumeFit(n, matchedJob, plainText);
    (n as any).__lastStudioDraft = draft;
    (n as any).__lastStudioAtsFit = atsFit;
  }
  if (action === "studio.publish") {
    const draft = (n.studioDrafts || []).find((x) => x.id === d.draftId);
    if (!draft) throw Error("Draft not found");
    draft.shareToken = draft.shareToken || crypto.randomUUID().slice(0, 18);
    draft.publishedAt = draft.publishedAt || now;
    draft.shareUrl = `https://demo.jobnester.local/api/public/studio/${draft.shareToken}`;
    draft.updatedAt = now;
    (n as any).__lastStudioDraft = draft;
  }
  if (action === "studio.deleteDraft") {
    n.studioDrafts = (n.studioDrafts || []).filter((x) => x.id !== d.draftId);
  }
  if (action === "studio.updateDraft") {
    const draft = (n.studioDrafts || []).find((x) => x.id === d.draftId);
    if (!draft) throw Error("Draft not found");
    const structured = applyBoldTerms(
      structuredFromPlainText(d.plainText),
      draft.boldTerms || [],
    );
    draft.structured = structured;
    draft.plainText = plainTextFromStructured(structured);
    draft.updatedAt = now;
    const matchedJob = n.jobs.find((job) => job.id === draft.jobId);
    if (matchedJob) applyDemoResumeFit(n, matchedJob, draft.plainText);
    (n as any).__lastStudioDraft = draft;
    (n as any).__lastStudioAtsFit = scoreAtsFit(
      draft.plainText,
      draft.jdText || "",
      draft.boldTerms || [],
    );
  }
  if (action === "studio.editChat") {
    const draft = (n.studioDrafts || []).find((x) => x.id === d.draftId);
    if (!draft) throw Error("Draft not found");
    const note = String(d.message || "").trim();
    const sections = [...(draft.structured?.sections || [])];
    if (sections[0]) {
      sections[0] = {
        ...sections[0],
        lines: [
          ...(sections[0].lines || []),
          [{ text: `Edit: ${note.slice(0, 240)}`, bold: false }],
        ],
      };
    }
    draft.structured = { ...draft.structured, sections };
    draft.plainText = plainTextFromStructured(draft.structured);
    draft.updatedAt = now;
    const matchedJob = n.jobs.find((job) => job.id === draft.jobId);
    if (matchedJob) applyDemoResumeFit(n, matchedJob, draft.plainText);
    (n as any).__lastStudioDraft = draft;
    (n as any).__lastStudioEditReply = `Applied: ${note.slice(0, 120)}`;
    (n as any).__lastStudioAtsFit = scoreAtsFit(
      draft.plainText,
      draft.jdText || "",
      draft.boldTerms || [],
    );
  }
  if (action === "scan")
    throw Error(
      "Live scanning requires the API and worker. Demo jobs are illustrative and are never presented as live results.",
    );
  if (action === "gmail.sync")
    throw Error(
      "Connect Gmail in the live app to synchronize recruitment messages.",
    );
  return n;
}

export { demoAction };
