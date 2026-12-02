import {
  DISCOVER_STUDIO_BATCH_LIMIT,
  clampDailyTarget,
  fingerprint,
  jobWorkplace,
  matchAll,
  normalize,
  rankDiscoverJobs,
  type CareerMode,
  type Job,
  type PostedWithin,
  type Profile,
  type Source,
  type WorkplaceType,
} from "@jobnester/core";
import {
  collect,
  normalizePosting,
} from "../../../../worker/src/collectors.js";

export type CrawlCandidate = Job & { crawlKey: string; alreadySaved: boolean };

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
  perSourceLimit?: number;
  resultLimit?: number;
  prompt?: string;
  keywords?: string[];
}): Promise<{
  jobs: CrawlCandidate[];
  crawled: number;
  cleaned: number;
  sourceErrors: { company: string; message: string }[];
}> {
  const perSource = opts.perSourceLimit ?? 40;
  const resultLimit = clampDailyTarget(
    opts.resultLimit ?? DISCOVER_STUDIO_BATCH_LIMIT,
  );
  const sourceErrors: { company: string; message: string }[] = [];
  const cleaned: Job[] = [];

  for (const source of opts.sources) {
    try {
      const raw = await collect(source);
      const posts = raw
        .map((row) => normalizePosting(source, row, opts.modes))
        .filter((j): j is Job => !!j)
        .slice(0, perSource);
      cleaned.push(...posts);
    } catch (e) {
      sourceErrors.push({
        company: source.company,
        message: (e as Error).message,
      });
    }
  }

  // Dedupe by URL / source record within this crawl batch.
  const seen = new Set<string>();
  const unique: Job[] = [];
  for (const job of cleaned) {
    const key = `${job.source}:${job.sourceId}|${job.url}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(job);
  }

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
      limit: resultLimit,
    },
  );

  const jobs: CrawlCandidate[] = ranked.map((job) => {
    const crawlKey = `${job.source}:${job.sourceId}`;
    return {
      ...job,
      crawlKey,
      alreadySaved:
        opts.existingUrls.has(job.url) ||
        opts.existingSourceKeys.has(crawlKey),
    };
  });

  return {
    jobs,
    crawled: cleaned.length,
    cleaned: unique.length,
    sourceErrors,
  };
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
