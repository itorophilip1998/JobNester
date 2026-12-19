import {
  canonicalUrl,
  isSearchProvider,
  normalize,
  type CareerMode,
  type Job,
  type Source,
} from "@jobnester/core";
import {
  fetchPublicText,
  nextData,
  parseJobrightDetail,
  parseLinkedInDetailHtml,
  parseSimplyHiredJobPage,
} from "./aggregator-collect.js";
import {
  normalizePosting,
  originalPostingUrl,
  stripHtml,
} from "./collectors.js";

const ATS_UA = "JobNester/0.1 (personal career manager)";
const boardCache = new Map<string, Promise<any[]>>();

function hostOf(raw: string) {
  try {
    return new URL(raw).hostname.replace(/^www\./i, "").toLowerCase();
  } catch {
    return "";
  }
}

export function isAggregatorJobUrl(raw: string) {
  return /(^|\.)(linkedin\.com|indeed\.com|simplyhired\.com|jobright\.ai)$/i.test(
    hostOf(raw),
  );
}

export function isSpecificJobUrl(raw: string) {
  try {
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    const host = url.hostname.replace(/^www\./i, "").toLowerCase();
    const path = url.pathname;
    if (url.searchParams.get("gh_jid") || url.searchParams.get("jk")) return true;
    if (
      /greenhouse\.io$/i.test(host) &&
      /^\d{4,}$/.test(url.searchParams.get("token") || "")
    )
      return true;
    if (/\/(?:listing|jobs?)\/\d{4,}(?:\/|$)/i.test(path)) return true;
    if (/\/jobs\/info\/[a-z0-9]+/i.test(path)) return true;
    if (/linkedin\.com$/i.test(host) && /\/jobs\/view\//i.test(path)) return true;
    if (/simplyhired\.com$/i.test(host) && /\/job\//i.test(path)) return true;
    if (
      /(greenhouse\.io|lever\.co|ashbyhq\.com)$/i.test(host) &&
      /\/(jobs|postings)?\/?[a-z0-9-]{8,}/i.test(path)
    )
      return /\/[a-z0-9-]{8,}(?:\/|$)/i.test(path);
    return false;
  } catch {
    return false;
  }
}

function greenhouseJobId(raw: string) {
  try {
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    const host = url.hostname.replace(/^www\./i, "").toLowerCase();
    const ghJid =
      url.searchParams.get("gh_jid") ||
      (/greenhouse\.io$/i.test(host) ? url.searchParams.get("token") || "" : "");
    if (/^\d{4,}$/.test(ghJid)) return ghJid;
    return url.pathname.match(/\/(?:listing|jobs?)\/(\d{4,})(?:\/|$)/i)?.[1] || "";
  } catch {
    return "";
  }
}

function companySlugs(company: string, companyUrl = "") {
  const slugs: string[] = [];
  const add = (value: string) => {
    const slug = value.toLowerCase().replace(/[^a-z0-9_-]/g, "");
    if (slug.length >= 2 && slug.length <= 100 && !slugs.includes(slug))
      slugs.push(slug);
  };
  if (companyUrl) {
    try {
      const host = new URL(companyUrl).hostname.replace(/^www\./i, "");
      for (const label of host.split(".")) {
        if (!/^(www|jobs|careers|com|io|ai|co)$/i.test(label)) add(label);
      }
    } catch {
      /* ignore */
    }
  }
  const cleaned = company
    .replace(/\b(inc|llc|ltd|corp|corporation|company|labs|systems|group)\b/gi, " ")
    .trim();
  add(cleaned.replace(/[^a-z0-9]+/gi, ""));
  add(cleaned.replace(/[^a-z0-9]+/gi, "-"));
  const first = cleaned.split(/\s+/)[0] || "";
  add(first);
  return slugs.slice(0, 4);
}

function titleScore(a: string, b: string) {
  const na = normalize(a);
  const nb = normalize(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  if (na.includes(nb) || nb.includes(na)) return 0.92;
  const left = new Set(na.split(" ").filter((w) => w.length > 2));
  const right = nb.split(" ").filter((w) => w.length > 2);
  if (!right.length) return 0;
  return right.filter((w) => left.has(w)).length / right.length;
}

async function fetchJson(url: string): Promise<any | null> {
  try {
    const response = await fetch(url, {
      headers: { Accept: "application/json", "User-Agent": ATS_UA },
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  }
}

async function boardJobs(provider: "greenhouse" | "lever" | "ashby", board: string) {
  const key = `${provider}:${board}`;
  if (!boardCache.has(key)) {
    boardCache.set(
      key,
      (async () => {
        if (provider === "greenhouse") {
          const data = await fetchJson(
            `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(board)}/jobs?content=true`,
          );
          return Array.isArray(data?.jobs) ? data.jobs : [];
        }
        if (provider === "lever") {
          const data = await fetchJson(
            `https://api.lever.co/v0/postings/${encodeURIComponent(board)}?mode=json`,
          );
          return Array.isArray(data) ? data : [];
        }
        const data = await fetchJson(
          `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(board)}?includeCompensation=true`,
        );
        return Array.isArray(data?.jobs) ? data.jobs : [];
      })(),
    );
  }
  return boardCache.get(key)!;
}

function humanizeBoard(slug: string) {
  return slug
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}

function atsSource(
  company: string,
  provider: "greenhouse" | "lever" | "ashby",
  board: string,
): Source {
  return {
    id: `original:${provider}:${board}`,
    provider,
    board,
    company: company || humanizeBoard(board),
    enabled: true,
    lastRun: null,
    lastError: null,
  };
}

function rawTitle(row: any) {
  return String(row.title || row.text || "");
}

async function matchCompanyBoardJob(
  company: string,
  title: string,
  modes: CareerMode[],
  companyUrl = "",
) {
  for (const board of companySlugs(company, companyUrl)) {
    for (const provider of ["greenhouse", "lever", "ashby"] as const) {
      const rows = await boardJobs(provider, board);
      if (!rows.length) continue;
      let best: any = null;
      let score = 0;
      for (const row of rows) {
        const next = titleScore(title, rawTitle(row));
        if (next > score) {
          score = next;
          best = row;
        }
      }
      if (best && score >= 0.72) {
        const job = normalizePosting(atsSource(company, provider, board), best, modes);
        if (job) return job;
      }
    }
  }
  return null;
}

async function fetchGreenhouseJob(board: string, jobId: string, modes: CareerMode[]) {
  const data = await fetchJson(
    `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(board)}/jobs/${encodeURIComponent(jobId)}`,
  );
  if (!data?.id) return null;
  return normalizePosting(
    atsSource(humanizeBoard(board), "greenhouse", board),
    data,
    modes,
    undefined,
    { requireModeMatch: false },
  );
}

async function fetchBoardJobByUrl(
  raw: string,
  modes: CareerMode[],
): Promise<Job | null> {
  const url = originalPostingUrl(raw);
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const host = parsed.hostname.replace(/^www\./i, "").toLowerCase();
  const path = parsed.pathname.replace(/\/+$/, "");
  const ghBoardFromQuery = /greenhouse\.io$/i.test(host)
    ? parsed.searchParams.get("for") || ""
    : "";
  const ghBoardPath = /^(?:job-)?boards\.greenhouse\.io$/i.test(host)
    ? path.match(/^\/([a-zA-Z0-9_-]+)/)?.[1]
    : "";
  const ghBoard =
    ghBoardFromQuery ||
    (ghBoardPath && !/^(embed|jobs)$/i.test(ghBoardPath) ? ghBoardPath : "");
  const ghId = greenhouseJobId(url);
  if (ghBoard && ghId) return fetchGreenhouseJob(ghBoard, ghId, modes);
  const leverBoard = /^jobs\.lever\.co$/i.test(host)
    ? path.match(/^\/([a-zA-Z0-9_-]+)/)?.[1]
    : "";
  const leverId = path.match(
    /\/([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})/i,
  )?.[1];
  if (leverBoard && leverId) {
    const rows = await boardJobs("lever", leverBoard);
    const row = rows.find((item) => String(item.id) === leverId);
    return row
      ? normalizePosting(
          atsSource(humanizeBoard(leverBoard), "lever", leverBoard),
          row,
          modes,
          undefined,
          { requireModeMatch: false },
        )
      : null;
  }
  const ashbyBoard = /^jobs\.ashbyhq\.com$/i.test(host)
    ? path.match(/^\/([a-zA-Z0-9_-]+)/)?.[1]
    : "";
  const ashbyId = path.match(
    /\/([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})/i,
  )?.[1];
  if (ashbyBoard && ashbyId) {
    const rows = await boardJobs("ashby", ashbyBoard);
    const row = rows.find((item) => String(item.id) === ashbyId);
    return row
      ? normalizePosting(
          atsSource(humanizeBoard(ashbyBoard), "ashby", ashbyBoard),
          row,
          modes,
          undefined,
          { requireModeMatch: false },
        )
      : null;
  }
  return null;
}

async function fetchAggregatorDetail(job: {
  url: string;
  source?: string;
  sourceId?: string;
  company?: string;
  title?: string;
}) {
  const host = hostOf(job.url);
  try {
    if (/jobright\.ai$/i.test(host) || job.source === "jobright") {
      const id =
        job.url.match(/\/jobs\/info\/([a-z0-9]+)/i)?.[1] || job.sourceId || "";
      if (!id) return null;
      const html = await fetchPublicText(`https://jobright.ai/jobs/info/${id}`);
      return parseJobrightDetail(nextData(html));
    }
    if (/simplyhired\.com$/i.test(host) || job.source === "indeed") {
      const id =
        job.url.match(/\/job\/([^/?#]+)/i)?.[1] ||
        new URL(job.url).searchParams.get("jk") ||
        job.sourceId ||
        "";
      if (!id) return null;
      const html = await fetchPublicText(
        `https://www.simplyhired.com/job/${encodeURIComponent(id)}`,
      );
      return parseSimplyHiredJobPage(nextData(html));
    }
    if (/linkedin\.com$/i.test(host) || job.source === "linkedin") {
      const id =
        job.url.match(/(\d{6,})(?:\/|$|\?)/)?.[1] || job.sourceId || "";
      if (!id) return null;
      const html = await fetchPublicText(
        `https://www.linkedin.com/jobs-guest/jobs/api/jobPosting/${id}`,
        12000,
      );
      const description = parseLinkedInDetailHtml(html);
      if (description.length < 40) return null;
      return {
        id,
        title: job.title || "",
        company: job.company || "",
        url: `https://www.linkedin.com/jobs/view/${id}`,
        absolute_url: `https://www.linkedin.com/jobs/view/${id}`,
        description,
      };
    }
  } catch {
    return null;
  }
  return null;
}

function mergeHydrated(job: Job, raw: any, modes: CareerMode[], source: Source) {
  const normalized = normalizePosting(
    source,
    {
      ...raw,
      title: raw.title || job.title,
      company: raw.company || job.company,
      absolute_url: originalPostingUrl(raw.absolute_url || raw.url || job.url),
    },
    modes,
  );
  if (!normalized) {
    return {
      ...job,
      url: canonicalUrl(originalPostingUrl(raw.url || job.url)),
      description: stripHtml(String(raw.description || job.description)).slice(
        0,
        50000,
      ),
    };
  }
  return {
    ...job,
    ...normalized,
    id: job.id,
    source: job.source,
    sourceId: job.sourceId,
    matches: job.matches,
  };
}

export async function hydrateOriginalJob(
  job: Job,
  modes: CareerMode[],
): Promise<Job> {
  const rewritten = {
    ...job,
    url: canonicalUrl(originalPostingUrl(job.url)),
  };
  if (!isSearchProvider(job.source) && !isAggregatorJobUrl(rewritten.url)) {
    const atsFromUrl = await fetchBoardJobByUrl(rewritten.url, modes);
    return atsFromUrl
      ? { ...rewritten, ...atsFromUrl, id: job.id, matches: job.matches }
      : rewritten;
  }
  const atsFromUrl = await fetchBoardJobByUrl(rewritten.url, modes);
  if (atsFromUrl) {
    return {
      ...rewritten,
      ...atsFromUrl,
      id: job.id,
      matches: job.matches,
    };
  }

  let detail: any = null;
  if (isSearchProvider(job.source) || isAggregatorJobUrl(job.url)) {
    detail = await fetchAggregatorDetail(rewritten);
  }
  const company = String(detail?.company || rewritten.company);
  const title = String(detail?.title || rewritten.title);
  const matched = await matchCompanyBoardJob(
    company,
    title,
    modes,
    String(detail?.companyUrl || ""),
  );
  if (matched) {
    return {
      ...rewritten,
      ...matched,
      id: job.id,
      source: job.source,
      sourceId: job.sourceId,
      matches: job.matches,
    };
  }
  if (detail) {
    const source: Source = {
      id: `detail:${job.source}`,
      provider: (job.source as Source["provider"]) || "linkedin",
      board: "search",
      company,
      enabled: true,
      lastRun: null,
      lastError: null,
    };
    return mergeHydrated(rewritten, detail, modes, source);
  }
  return rewritten;
}

export async function fetchJobFromCareerUrl(
  raw: string,
  modes: CareerMode[],
  resolveBoard?: (url: string) => Promise<{ provider: string; board: string } | null>,
): Promise<Job | null> {
  if (!isSpecificJobUrl(raw)) return null;
  const ats = await fetchBoardJobByUrl(raw, modes);
  if (ats) return ats;
  const ghId = greenhouseJobId(raw);
  if (ghId && resolveBoard) {
    const board = await resolveBoard(raw);
    if (board?.provider === "greenhouse" && board.board) {
      const job = await fetchGreenhouseJob(board.board, ghId, modes);
      if (job) return job;
    }
  }
  const detail = await fetchAggregatorDetail({ url: raw });
  if (!detail) return null;
  const matched = await matchCompanyBoardJob(
    detail.company,
    detail.title,
    modes,
    detail.companyUrl || "",
  );
  if (matched) return matched;
  const provider = /jobright/i.test(raw)
    ? "jobright"
    : /linkedin/i.test(raw)
      ? "linkedin"
      : "indeed";
  return normalizePosting(
    {
      id: "career-url",
      provider,
      board: "search",
      company: detail.company,
      enabled: true,
      lastRun: null,
      lastError: null,
    },
    detail,
    modes,
    undefined,
    { requireModeMatch: false },
  );
}

export async function hydrateDiscoverJobs(jobs: Job[], modes: CareerMode[]) {
  const out: Job[] = new Array(jobs.length);
  let i = 0;
  async function worker() {
    while (i < jobs.length) {
      const idx = i++;
      const job = jobs[idx];
      try {
        out[idx] = await hydrateOriginalJob(job, modes);
      } catch {
        out[idx] = { ...job, url: canonicalUrl(originalPostingUrl(job.url)) };
      }
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(3, jobs.length) }, () => worker()),
  );
  return out;
}
