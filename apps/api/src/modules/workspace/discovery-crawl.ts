import {
  DISCOVER_STUDIO_BATCH_LIMIT,
  canonicalUrl,
  clampDailyTarget,
  fingerprint,
  jobWorkplace,
  matchAll,
  normalize,
  rankDiscoverJobs,
  urlsReferToSameJob,
  type CareerMode,
  type Job,
  type PostedWithin,
  type Profile,
  type Source,
  type Stage,
  type WorkplaceType,
} from "@jobnester/core";
import {
  collectBoard,
  normalizePosting,
} from "../../../../worker/src/collectors.js";
import {
  fetchJobFromCareerUrl,
  hydrateDiscoverJobs,
} from "../../../../worker/src/original-posting.js";

export type CrawlCandidate = Job & {
  crawlKey: string;
  alreadySaved: boolean;
  stage?: Stage | null;
  appliedAt?: string | null;
};

export async function crawlBoards(opts: {
  sources: Source[];
  profile: Profile;
  modes: CareerMode[];
  title: string;
  workplace: WorkplaceType;
  postedWithin: PostedWithin;
  modeId: string;
  existingUrls: Set<string>;
  existingSourceKeys: Set<string>;
  existingFingerprints?: Set<string>;
  appliedUrls?: Set<string>;
  appliedFingerprints?: Set<string>;
  appliedJobs?: Pick<Job, "company" | "title" | "url">[];
  perSourceLimit?: number;
  resultLimit?: number;
  prompt?: string;
  keywords?: string[];
  jobUrl?: string;
  resolveBoard?: (
    url: string,
  ) => Promise<{ provider: string; board: string } | null>;
}): Promise<{
  jobs: CrawlCandidate[];
  crawled: number;
  cleaned: number;
  siteTotal: number;
  skippedApplied: number;
  sourceStats: {
    id: string;
    company: string;
    provider: string;
    fetched: number;
    total: number;
  }[];
  sourceErrors: { company: string; message: string }[];
}> {
  const perSource = opts.perSourceLimit ?? 40;
  const resultLimit = clampDailyTarget(
    opts.resultLimit ?? DISCOVER_STUDIO_BATCH_LIMIT,
  );
  const sourceErrors: { company: string; message: string }[] = [];
  const sourceStats: {
    id: string;
    company: string;
    provider: string;
    fetched: number;
    total: number;
  }[] = [];
  const cleaned: Job[] = [];

  for (const source of opts.sources) {
    try {
      const collected = await collectBoard(source, {
        keywords: opts.title,
        workplace: opts.workplace,
        limit: perSource,
      });
      const posts = collected.rows
        .map((row) => normalizePosting(source, row, opts.modes))
        .filter((j): j is Job => !!j)
        .slice(0, perSource);
      cleaned.push(...posts);
      sourceStats.push({
        id: source.id,
        company: source.company,
        provider: source.provider,
        fetched: posts.length,
        total: Math.max(collected.total || 0, posts.length),
      });
    } catch (e) {
      sourceErrors.push({
        company: source.company,
        message: (e as Error).message,
      });
      sourceStats.push({
        id: source.id,
        company: source.company,
        provider: source.provider,
        fetched: 0,
        total: 0,
      });
    }
  }

  // Dedupe by URL / source record / fingerprint within this crawl batch.
  const seen = new Set<string>();
  const seenFingerprints = new Set<string>();
  const unique: Job[] = [];
  for (const job of cleaned) {
    const key = `${job.source}:${job.sourceId}|${job.url}`;
    const fp = fingerprint(job);
    if (seen.has(key) || seenFingerprints.has(fp)) continue;
    seen.add(key);
    seenFingerprints.add(fp);
    unique.push(job);
  }

  const appliedUrls = opts.appliedUrls || new Set<string>();
  const appliedFingerprints = opts.appliedFingerprints || new Set<string>();
  const appliedJobs = opts.appliedJobs || [];
  const existingFingerprints = opts.existingFingerprints || new Set<string>();

  const ranked = rankDiscoverJobs(
    unique.map((j, i) => ({
      ...matchAll(j, opts.profile, opts.modes),
      id: `crawl-${i}`,
    })),
    {
      modeId: opts.modeId || opts.modes[0]?.id || "fullstack",
      workplace: opts.workplace,
      title: opts.title,
      prompt: opts.prompt || "",
      keywords: opts.keywords || [],
      postedWithin: opts.postedWithin,
      limit: Math.max(resultLimit * 3, resultLimit + (opts.appliedJobs?.length || 0)),
    },
  );

  const pinned = opts.jobUrl
    ? await fetchJobFromCareerUrl(opts.jobUrl, opts.modes, opts.resolveBoard)
    : null;
  const hydrated = (
    await hydrateDiscoverJobs(ranked, opts.modes)
  ).map((job) => matchAll(job, opts.profile, opts.modes));
  const reranked = rankDiscoverJobs(hydrated, {
    modeId: opts.modeId || opts.modes[0]?.id || "fullstack",
    workplace: opts.workplace,
    title: opts.title,
    prompt: opts.prompt || "",
    keywords: opts.keywords || [],
    postedWithin: opts.postedWithin,
    limit: Math.max(resultLimit * 3, resultLimit + (opts.appliedJobs?.length || 0)),
  });
  const ordered = pinned
    ? [
        matchAll(pinned, opts.profile, opts.modes),
        ...reranked.filter(
          (job) =>
            job.url !== canonicalUrlSafe(pinned.url) &&
            fingerprint(job) !== fingerprint(pinned),
        ),
      ]
    : reranked;

  const jobs: CrawlCandidate[] = [];
  let skippedApplied = 0;
  for (const job of ordered) {
    const crawlKey = `${job.source}:${job.sourceId}`;
    const fp = fingerprint(job);
    const alreadyApplied = jobWasApplied(
      job,
      appliedUrls,
      appliedFingerprints,
      appliedJobs,
    );
    if (alreadyApplied) {
      skippedApplied += 1;
      continue;
    }
    const alreadySaved =
      opts.existingUrls.has(job.url) ||
      opts.existingSourceKeys.has(crawlKey) ||
      existingFingerprints.has(fp);
    jobs.push({
      ...job,
      crawlKey,
      alreadySaved,
      stage: alreadySaved ? "Saved" : null,
    });
    if (jobs.length >= resultLimit) break;
  }

  return {
    jobs,
    crawled: cleaned.length,
    cleaned: unique.length,
    siteTotal: sourceStats.reduce((sum, row) => sum + row.total, 0),
    skippedApplied,
    sourceStats,
    sourceErrors,
  };
}

const COMPANY_TAIL =
  /(incorporated|corporation|company|limited|technologies|technology|systems|system|labs|lab|inc|llc|ltd|corp|group|hq|ai)$/;

function companyMatchKey(name: string) {
  let key = normalize(name).replace(/\s+/g, "");
  let previous = "";
  while (key && key !== previous) {
    previous = key;
    key = key.replace(COMPANY_TAIL, "");
  }
  return key;
}

function companiesLikelySame(a: string, b: string) {
  const left = companyMatchKey(a);
  const right = companyMatchKey(b);
  if (!left || !right) return false;
  if (left === right) return true;
  const [short, long] =
    left.length <= right.length ? [left, right] : [right, left];
  return short.length >= 4 && long.includes(short);
}

function titlesLikelySame(a: string, b: string) {
  const left = normalize(a);
  const right = normalize(b);
  if (!left || !right) return false;
  if (left === right) return true;
  return left.includes(right) || right.includes(left);
}

function jobWasApplied(
  job: Job,
  appliedUrls: Set<string>,
  appliedFingerprints: Set<string>,
  appliedJobs: Pick<Job, "company" | "title" | "url">[],
) {
  if (appliedUrls.has(job.url) || appliedFingerprints.has(fingerprint(job)))
    return true;
  if ([...appliedUrls].some((url) => urlsReferToSameJob(url, job.url)))
    return true;
  return appliedJobs.some(
    (applied) =>
      urlsReferToSameJob(applied.url, job.url) ||
      (companiesLikelySame(applied.company, job.company) &&
        titlesLikelySame(applied.title, job.title)),
  );
}

function canonicalUrlSafe(raw: string) {
  try {
    return canonicalUrl(raw);
  } catch {
    return raw;
  }
}

export function titleTokensHit(title: string, job: Job) {
  const tokens = normalize(title)
    .split(" ")
    .filter((t) => t.length > 2);
  if (!tokens.length) return true;
  const hay = normalize(`${job.title} ${job.description}`);
  return tokens.some((t) => hay.includes(t));
}

export function workplaceHit(job: Job, workplace: WorkplaceType) {
  const wp = jobWorkplace(job);
  if (workplace === "remote") return wp === "remote" || wp === "hybrid";
  return wp === workplace;
}

export { fingerprint };
