import { isSearchProvider, type Source } from "@jobnester/core";

export type CollectQuery = {
  keywords?: string;
  workplace?: string;
  limit?: number;
};

export type CollectBoardResult = {
  rows: any[];
  total: number;
};

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function decode(value: string) {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .trim();
}

function textOf(html: string) {
  return decode(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " "),
  );
}

export async function fetchPublicText(
  url: string,
  timeoutMs = 18000,
): Promise<string> {
  return fetchText(url, timeoutMs);
}

async function fetchText(url: string, timeoutMs = 18000): Promise<string> {
  let lastStatus = 0;
  for (let attempt = 0; attempt < 3; attempt++) {
    const response = await fetch(url, {
      headers: {
        "User-Agent": UA,
        Accept:
          "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
      },
      redirect: "follow",
      signal: AbortSignal.timeout(timeoutMs),
    });
    lastStatus = response.status;
    if (response.status === 429 || response.status === 503) {
      await new Promise((resolve) => setTimeout(resolve, 800 * (attempt + 1)));
      continue;
    }
    if (!response.ok) throw Error(`Source returned HTTP ${response.status}`);
    const length = Number(response.headers.get("content-length") || 0);
    if (length > 8_000_000) throw Error("Source response exceeds size limit");
    const text = await response.text();
    if (text.length > 8_000_000) throw Error("Source response exceeds size limit");
    return text;
  }
  throw Error(`Source returned HTTP ${lastStatus || 429}`);
}

export function nextData(html: string): any | null {
  const match = html.match(
    /<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/,
  );
  if (!match?.[1]) return null;
  try {
    return JSON.parse(match[1]);
  } catch {
    return null;
  }
}

function searchKeywords(source: Source, query?: CollectQuery) {
  const fromQuery = (query?.keywords || "").trim();
  if (fromQuery) return fromQuery;
  if (source.board && source.board !== "search")
    return source.board.replace(/-/g, " ");
  return "software engineer";
}

export function parseLinkedInSearchHtml(html: string) {
  const jobs: any[] = [];
  const seen = new Set<string>();
  const chunks = html.split(/data-entity-urn="urn:li:jobPosting:/i).slice(1);
  for (const chunk of chunks) {
    const id = chunk.match(/^(\d+)/)?.[1];
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const title = textOf(
      chunk.match(
        /base-search-card__title[^>]*>([\s\S]*?)<\/h3>/i,
      )?.[1] ||
        chunk.match(/sr-only[^>]*>([\s\S]*?)<\/span>/i)?.[1] ||
        "",
    );
    const company = textOf(
      chunk.match(
        /base-search-card__subtitle[^>]*>([\s\S]*?)<\/h4>/i,
      )?.[1] || "",
    );
    const location = textOf(
      chunk.match(
        /job-search-card__location[^>]*>([\s\S]*?)<\/span>/i,
      )?.[1] || "",
    );
    const href =
      chunk.match(
        /href="(https:\/\/(?:www\.)?linkedin\.com\/jobs\/view\/[^"?]+)/i,
      )?.[1] || `https://www.linkedin.com/jobs/view/${id}`;
    const postedAt = chunk.match(/datetime="([^"]+)"/)?.[1] || "";
    if (!title) continue;
    jobs.push({
      id,
      title,
      company: company || "LinkedIn",
      location: location || "Not specified",
      url: href.split("?")[0],
      absolute_url: href.split("?")[0],
      publishedAt: postedAt,
      description: [title, company, location].filter(Boolean).join(" · "),
    });
  }
  return jobs;
}

export function parseLinkedInDetailHtml(html: string) {
  const markup =
    html.match(
      /show-more-less-html__markup[^>]*>([\s\S]*?)<\/div>/i,
    )?.[1] || "";
  return textOf(markup);
}

export function parseListedTotal(raw: unknown) {
  if (typeof raw === "number" && Number.isFinite(raw) && raw >= 0)
    return Math.round(raw);
  const text = String(raw || "").trim();
  if (!text) return 0;
  const plus = /\+$/.test(text.replace(/,/g, ""));
  const digits = text.replace(/[^\d]/g, "");
  if (!digits) return 0;
  const value = Number(digits);
  if (!Number.isFinite(value)) return 0;
  return plus ? value : value;
}

export function parseJobrightTotal(payload: any) {
  const props = payload?.props?.pageProps || payload?.pageProps || payload || {};
  return parseListedTotal(props.totalJobs);
}

export function parseSimplyHiredTotal(payload: any) {
  const props = payload?.props?.pageProps || payload?.pageProps || payload || {};
  return parseListedTotal(props.resultCount ?? props.resultCountNoFilters);
}

export function parseLinkedInTotal(html: string) {
  const header = html.match(
    /results-context-header__job-count[^>]*>([\s\S]*?)</i,
  )?.[1];
  if (header) return parseListedTotal(header);
  const results = html.match(/([\d,\+]+)\s+results/i)?.[1];
  return parseListedTotal(results);
}

export function parseJobrightJobs(payload: any) {
  const props = payload?.props?.pageProps || payload?.pageProps || payload || {};
  const list = Array.isArray(props.jobList)
    ? props.jobList
    : props.dataSource
      ? [props.dataSource]
      : [];
  const jobs: any[] = [];
  for (const row of list) {
    const jr = row?.jobResult || {};
    const cr = row?.companyResult || {};
    const id = String(jr.jobId || "");
    const title = String(jr.jobTitle || "").trim();
    if (!id || !title) continue;
    const url =
      String(jr.url || jr.applyLink || "").split("?")[0] ||
      `https://jobright.ai/jobs/info/${id}`;
    const responsibilities = Array.isArray(jr.coreResponsibilities)
      ? jr.coreResponsibilities.join("\n")
      : "";
    const description = [
      jr.jobSummary,
      jr.jdResponsibilitySummary,
      responsibilities,
      jr.workModel,
      jr.salaryDesc,
    ]
      .filter(Boolean)
      .join("\n");
    jobs.push({
      id,
      title,
      company: String(cr.companyName || "Jobright"),
      location: String(jr.jobLocation || jr.jobLocations?.[0] || "Not specified"),
      url,
      absolute_url: url,
      description,
      salary: jr.salaryDesc || "",
      workplaceType: String(jr.workModel || ""),
      isRemote: jr.isRemote === true || /remote/i.test(String(jr.workModel || "")),
      employmentType: jr.employmentType || "",
      publishedAt: jr.publishTime
        ? String(jr.publishTime).replace(" ", "T")
        : "",
    });
  }
  return jobs;
}

export function parseSimplyHiredJobs(payload: any) {
  const props = payload?.props?.pageProps || payload?.pageProps || payload || {};
  const rows = Array.isArray(props.jobs) ? props.jobs : [];
  const featured = props.viewJobData || {};
  const jobs: any[] = [];
  for (const row of rows) {
    const id = String(row.jobKey || "");
    const title = String(row.title || "").trim();
    if (!id || !title) continue;
    const url = `https://www.simplyhired.com/job/${id}`;
    const featuredMatch = featured.jobKey === id;
    const description = featuredMatch
      ? String(featured.jobDescriptionHtml || row.snippet || "")
      : String(row.snippet || "");
    const remote = Array.isArray(row.remoteAttributes)
      ? row.remoteAttributes.join(" ")
      : "";
    jobs.push({
      id,
      title,
      company: String(row.company || featured.employerName || "Indeed"),
      location: String(
        row.location || featured.formattedLocation || "Not specified",
      ),
      url,
      absolute_url: url,
      description,
      salary: row.salaryInfo || featured.compensation || "",
      workplaceType: remote,
      isRemote: /remote/i.test(`${remote} ${row.location || ""}`),
      publishedAt: row.dateOnIndeed || featured.dateOnIndeed || "",
    });
  }
  return jobs;
}

export function parseSimplyHiredJobPage(payload: any) {
  const props = payload?.props?.pageProps || payload?.pageProps || payload || {};
  const view = props.viewJobData || props;
  const id = String(view.jobKey || props.jobKey || "");
  const title = String(view.jobTitle || view.displayTitle || props.jobTitle || "").trim();
  if (!id || !title) return null;
  const url = `https://www.simplyhired.com/job/${id}`;
  return {
    id,
    title,
    company: String(view.employerName || props.employerName || "Indeed"),
    location: String(
      view.formattedLocation || props.formattedLocation || "Not specified",
    ),
    url,
    absolute_url: url,
    description: String(view.jobDescriptionHtml || props.jobDescriptionHtml || ""),
    salary: String(view.compensation || props.compensation || ""),
    publishedAt: view.dateOnIndeed || props.dateOnIndeed || "",
  };
}

export function parseJobrightDetail(payload: any) {
  const props = payload?.props?.pageProps || payload?.pageProps || payload || {};
  const ds = props.dataSource || {};
  const jr = ds.jobResult || {};
  const cr = ds.companyResult || {};
  const id = String(jr.jobId || props.jobHashedId || "");
  const title = String(jr.jobNlpTitle || jr.jobTitle || "")
    .replace(/\s+Job Details\s*\|.*$/i, "")
    .trim();
  if (!id || !title) return null;
  const qualifications = jr.qualifications || jr.detailQualifications || {};
  const mustHave = Array.isArray(qualifications.mustHave)
    ? qualifications.mustHave
    : [
        ...(qualifications.mustHave?.yoe || []),
        ...(qualifications.mustHave?.education || []),
        ...((qualifications.mustHave?.hardSkill || []).map((s: any) => s.skill || s)),
      ];
  const skills = Array.isArray(jr.jdCoreSkills)
    ? jr.jdCoreSkills.map((s: any) => s.skill || s).filter(Boolean)
    : [];
  const description = [
    jr.jobSummary,
    jr.jdResponsibilitySummary || ds.jdResponsibilitySummary,
    Array.isArray(jr.coreResponsibilities) ? jr.coreResponsibilities.join("\n") : "",
    mustHave.length ? `Requirements:\n${mustHave.join("\n")}` : "",
    skills.length ? `Skills: ${skills.join(", ")}` : "",
    jr.workModel,
    jr.salaryDesc,
  ]
    .filter(Boolean)
    .join("\n");
  const url = `https://jobright.ai/jobs/info/${id}`;
  return {
    id,
    title,
    company: String(cr.companyName || "Jobright"),
    companyUrl: String(cr.companyURL || ""),
    location: String(jr.jobLocation || jr.jobLocations?.[0] || "Not specified"),
    url,
    absolute_url: url,
    description,
    salary: jr.salaryDesc || "",
    workplaceType: String(jr.workModel || ""),
    isRemote: jr.isRemote === true || /remote/i.test(String(jr.workModel || "")),
    employmentType: jr.employmentType || "",
    publishedAt: jr.publishTime ? String(jr.publishTime).replace(" ", "T") : "",
  };
}

export function parseIndeedMosaic(html: string) {
  const match = html.match(
    /window\.mosaic\.providerData\["mosaic-provider-jobcards"\]\s*=\s*(\{[\s\S]*?\});/,
  );
  if (!match?.[1]) return [];
  try {
    const data = JSON.parse(match[1]);
    const rows =
      data?.metaData?.mosaicProviderJobCardsModel?.results || data?.results || [];
    if (!Array.isArray(rows)) return [];
    return rows
      .map((row: any) => {
        const id = String(row.jobkey || row.jobKey || "");
        const title = String(row.title || row.displayTitle || "").trim();
        if (!id || !title) return null;
        const url = `https://www.indeed.com/viewjob?jk=${encodeURIComponent(id)}`;
        return {
          id,
          title,
          company: String(row.company || row.companyName || "Indeed"),
          location: String(row.formattedLocation || row.jobLocation || "Remote"),
          url,
          absolute_url: url,
          description: String(row.snippet || row.jobDescription || title),
          salary: String(row.salarySnippet?.text || row.salary || ""),
          publishedAt: row.pubDate || "",
        };
      })
      .filter(Boolean);
  } catch {
    return [];
  }
}

function jobrightSeoSlugs(title: string, workplace?: string) {
  const base =
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "software-engineer";
  const variants = [base];
  if (!/(engineer|developer|architect)$/.test(base))
    variants.push(`${base}-engineer`);
  if (/full-?stack/.test(base))
    variants.push(
      "fullstack-engineer",
      "full-stack-engineer",
      "full-stack-developer",
    );
  if (base === "backend" || base.startsWith("backend-"))
    variants.push("backend-engineer");
  if (base === "frontend" || base.startsWith("frontend-"))
    variants.push("frontend-engineer");
  const prefixes = workplace === "remote" ? ["remote-", ""] : [""];
  const slugs: string[] = [];
  for (const prefix of prefixes) {
    for (const variant of variants) {
      const slug = `${prefix}${variant}-jobs-in-united-states`;
      if (!slugs.includes(slug)) slugs.push(slug);
    }
  }
  slugs.push("software-engineer-jobs-in-united-states");
  return slugs.slice(0, 8);
}

async function mapPool<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const out: R[] = [];
  let i = 0;
  async function worker() {
    while (i < items.length) {
      const idx = i++;
      out[idx] = await fn(items[idx]);
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, () => worker()),
  );
  return out;
}

async function collectLinkedIn(source: Source, query?: CollectQuery) {
  const keywords = searchKeywords(source, query);
  const limit = Math.max(10, query?.limit || 40);
  const params = new URLSearchParams({
    keywords,
    start: "0",
  });
  if (query?.workplace === "remote") params.set("f_WT", "2");
  const jobs: any[] = [];
  const seen = new Set<string>();
  for (const start of [0, 10, 20, 30]) {
    params.set("start", String(start));
    const html = await fetchText(
      `https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search?${params}`,
    );
    for (const job of parseLinkedInSearchHtml(html)) {
      if (seen.has(job.id)) continue;
      seen.add(job.id);
      jobs.push(job);
    }
    if (jobs.length >= limit) break;
  }
  let total = jobs.length;
  try {
    const searchParams = new URLSearchParams({ keywords });
    if (query?.workplace === "remote") searchParams.set("f_WT", "2");
    const searchHtml = await fetchText(
      `https://www.linkedin.com/jobs/search?${searchParams}`,
    );
    total = parseLinkedInTotal(searchHtml) || jobs.length;
  } catch {
    total = jobs.length;
  }
  const detailed = jobs.slice(0, 12);
  await mapPool(detailed, 3, async (job) => {
    try {
      const html = await fetchText(
        `https://www.linkedin.com/jobs-guest/jobs/api/jobPosting/${job.id}`,
        12000,
      );
      const description = parseLinkedInDetailHtml(html);
      if (description.length > 40) job.description = description;
    } catch {
      /* keep card summary */
    }
    return job;
  });
  if (!jobs.length) throw Error("LinkedIn returned no public job cards");
  return { rows: jobs.slice(0, limit), total: Math.max(total, jobs.length) };
}

async function collectJobright(source: Source, query?: CollectQuery) {
  const keywords = searchKeywords(source, query);
  const limit = Math.max(16, query?.limit || 40);
  let lastError = "";
  for (const slug of jobrightSeoSlugs(keywords, query?.workplace)) {
    try {
      const jobs: any[] = [];
      const seen = new Set<string>();
      let total = 0;
      for (let page = 1; page <= 4 && jobs.length < limit; page++) {
        const html = await fetchText(
          `https://jobright.ai/jobs/${slug}${page > 1 ? `?page=${page}` : ""}`,
        );
        const payload = nextData(html);
        if (page === 1) total = parseJobrightTotal(payload);
        const pageJobs = parseJobrightJobs(payload);
        if (!pageJobs.length) break;
        for (const job of pageJobs) {
          if (seen.has(job.id)) continue;
          seen.add(job.id);
          jobs.push(job);
        }
      }
      if (jobs.length)
        return { rows: jobs.slice(0, limit), total: Math.max(total, jobs.length) };
    } catch (e) {
      lastError = (e as Error).message;
    }
  }
  throw Error(lastError || "Jobright returned no public job listings");
}

async function collectIndeed(source: Source, query?: CollectQuery) {
  const keywords = searchKeywords(source, query);
  const limit = Math.max(10, query?.limit || 40);
  const indeedParams = new URLSearchParams({ q: keywords });
  if (query?.workplace === "remote") indeedParams.set("l", "Remote");
  try {
    const html = await fetchText(
      `https://www.indeed.com/jobs?${indeedParams}`,
    );
    const mosaic = parseIndeedMosaic(html);
    if (mosaic.length) {
      const totalMatch = html.match(
        /(?:totalResults|jobCount|resultsCount)["']?\s*[:=]\s*["']?([\d,]+)/i,
      );
      return {
        rows: mosaic.slice(0, limit),
        total: Math.max(parseListedTotal(totalMatch?.[1]), mosaic.length),
      };
    }
  } catch {
    /* Indeed often blocks automated search; SimplyHired is Indeed's public board. */
  }
  const hiredParams = new URLSearchParams({ q: keywords });
  if (query?.workplace === "remote") hiredParams.set("l", "remote");
  const html = await fetchText(
    `https://www.simplyhired.com/search?${hiredParams}`,
  );
  const payload = nextData(html);
  const jobs = parseSimplyHiredJobs(payload);
  if (!jobs.length) throw Error("Indeed returned no public job listings");
  return {
    rows: jobs.slice(0, limit),
    total: Math.max(parseSimplyHiredTotal(payload), jobs.length),
  };
}

export async function collectSearchBoard(
  source: Source,
  query?: CollectQuery,
): Promise<CollectBoardResult> {
  if (!isSearchProvider(source.provider))
    throw Error("Unsupported search provider");
  if (!/^[a-zA-Z0-9_-]{1,100}$/.test(source.board))
    throw Error("Invalid board identifier");
  if (source.provider === "linkedin") return collectLinkedIn(source, query);
  if (source.provider === "jobright") return collectJobright(source, query);
  return collectIndeed(source, query);
}
