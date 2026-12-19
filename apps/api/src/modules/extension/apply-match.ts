import { BadRequestException } from "@nestjs/common";
import type { StudioDraft } from "@prisma/client";
import {
  jobUrlIdentityKeys,
  normalize,
  urlsReferToSameJob,
  type CareerMode,
  type Job,
  type Portfolio,
  type Profile,
} from "@jobnester/core";
import type { AppService } from "../workspace/workspace.service.js";
import { db, json } from "../../common/prisma.js";
import { isPlaceholderResumeText } from "../../documents/portfolio-import.js";
import { looksLikeLinkedInTeaser, scrapeJobDescription } from "../../documents/jd-scrape.js";
import { parseBoardUrl } from "../../boards/board-sources.js";
import { fetchJobFromCareerUrl } from "../../../../worker/src/original-posting.js";
import { upsertDiscoveryJob } from "../workspace/studio-batches.js";

export const applyJobInclude = {
  application: true,
  studioDrafts: { orderBy: { updatedAt: "desc" as const }, take: 8 },
};

export type ApplyJobRow = NonNullable<
  Awaited<ReturnType<typeof loadJobById>>
>;

const generating = new Map<string, Promise<StudioDraft>>();

function loadJobById(id: string) {
  return db.job.findUnique({
    where: { id },
    include: applyJobInclude,
  });
}

function needlesFromUrl(url: string) {
  const keys = jobUrlIdentityKeys(url);
  const nums = keys.filter((key) => key.startsWith("num:")).map((key) => key.slice(4));
  const slugs = keys
    .filter((key) => key.startsWith("slug:"))
    .map((key) => key.slice(5));
  return { nums, slugs, tokens: [...new Set([...nums, ...slugs])] };
}

function payloadApplyUrls(payload: unknown) {
  const data = (payload || {}) as Partial<Job> & {
    applyUrl?: string;
    alternateUrls?: string[];
  };
  return [data.applyUrl, ...(data.alternateUrls || [])]
    .map((value) => String(value || "").trim())
    .filter(Boolean);
}

function jobMatchesApplyUrl(
  row: {
    url: string;
    payload: unknown;
    studioDrafts?: { jdUrl: string }[];
  },
  url: string,
) {
  if (urlsReferToSameJob(row.url, url)) return true;
  if (payloadApplyUrls(row.payload).some((item) => urlsReferToSameJob(item, url)))
    return true;
  if (row.studioDrafts?.some((draft) => urlsReferToSameJob(draft.jdUrl, url)))
    return true;
  const sourceId = String(
    ((row.payload || {}) as Partial<Job>).sourceId || "",
  )
    .trim()
    .toLowerCase();
  if (!sourceId) return false;
  return needlesFromUrl(url).slugs.includes(sourceId);
}

export function titlesLikelySame(a: string, b: string) {
  const left = normalize(a);
  const right = normalize(b);
  if (!left || !right) return false;
  if (left === right) return true;
  return left.includes(right) || right.includes(left);
}

const COMPANY_TAIL =
  /(incorporated|corporation|company|limited|technologies|technology|systems|system|labs|lab|inc|llc|ltd|corp|group|hq|ai)$/;

export function companyMatchKey(name: string) {
  let key = normalize(name).replace(/\s+/g, "");
  let previous = "";
  while (key && key !== previous) {
    previous = key;
    key = key.replace(COMPANY_TAIL, "");
  }
  return key;
}

export function companiesLikelySame(a: string, b: string) {
  const left = companyMatchKey(a);
  const right = companyMatchKey(b);
  if (!left || !right) return false;
  if (left === right) return true;
  const [short, long] =
    left.length <= right.length ? [left, right] : [right, left];
  return short.length >= 4 && long.includes(short);
}

function locationsLikelySame(a?: string | null, b?: string | null) {
  const left = normalize(a || "");
  const right = normalize(b || "");
  if (!left || !right) return true;
  return left === right || left.includes(right) || right.includes(left);
}

async function fetchLiveApplyJob(url: string, modes: CareerMode[]) {
  return fetchJobFromCareerUrl(url, modes, async (raw) => {
    const board = parseBoardUrl(raw);
    return board ? { provider: board.provider, board: board.board } : null;
  });
}

function pickPreferredSavedJob<
  T extends {
    discoveredAt: Date;
    location: string;
    title: string;
    application: { stage: string } | null;
  },
>(rows: T[], location?: string | null) {
  if (!rows.length) return null;
  const located = location
    ? rows.filter((row) => locationsLikelySame(row.location, location))
    : rows;
  const pool = located.length ? located : rows;
  const tracked = pool.filter((row) => row.application);
  const ranked = (tracked.length ? tracked : pool).slice().sort((a, b) => {
    const aOpen = a.application && a.application.stage !== "Applied" ? 0 : 1;
    const bOpen = b.application && b.application.stage !== "Applied" ? 0 : 1;
    if (aOpen !== bOpen) return aOpen - bOpen;
    return a.discoveredAt.getTime() - b.discoveredAt.getTime();
  });
  return ranked[0] || null;
}

export async function findJobsByCompanyTitle(
  company: string,
  title: string,
  location?: string | null,
) {
  if (!company.trim() || !title.trim()) return [];
  const rows = await db.job.findMany({
    where: { active: true },
    include: applyJobInclude,
    orderBy: { discoveredAt: "asc" },
    take: 400,
  });
  return rows.filter(
    (row) =>
      companiesLikelySame(row.company, company) &&
      titlesLikelySame(row.title, title) &&
      locationsLikelySame(row.location, location),
  );
}

async function findJobByCompanyTitle(live: Job) {
  const matches = await findJobsByCompanyTitle(
    live.company,
    live.title,
    live.location,
  );
  return (
    pickPreferredSavedJob(matches, live.location) ||
    (await findSavedJobForApplyUrl(live.url))
  );
}

async function preferTrackedSibling(job: ApplyJobRow) {
  const siblings = await findJobsByCompanyTitle(
    job.company,
    job.title,
    job.location,
  );
  return pickPreferredSavedJob(siblings, job.location) || job;
}

async function rememberApplyUrl(job: ApplyJobRow, applyUrl: string) {
  if (!applyUrl.trim()) return job;
  if (jobMatchesApplyUrl(job, applyUrl) && urlsReferToSameJob(job.url, applyUrl))
    return job;
  const payload = {
    ...(((job.payload || {}) as Record<string, unknown>) || {}),
  };
  const urls = new Set(payloadApplyUrls(payload));
  if ([...urls].some((item) => urlsReferToSameJob(item, applyUrl))) return job;
  if (urlsReferToSameJob(job.url, applyUrl)) return job;
  urls.add(applyUrl);
  payload.applyUrl = String(payload.applyUrl || applyUrl);
  payload.alternateUrls = [...urls];
  await db.job.update({
    where: { id: job.id },
    data: { payload: json(payload) },
  });
  return (await loadJobById(job.id)) || job;
}

export async function findSavedJobForApplyUrl(url: string) {
  const exact = await db.job.findFirst({
    where: { url },
    include: applyJobInclude,
  });
  if (exact) return exact;

  const { tokens, slugs } = needlesFromUrl(url);
  const filters = [
    ...tokens.flatMap((token) => [
      { url: { contains: token } },
      { studioDrafts: { some: { jdUrl: { contains: token } } } },
    ]),
    ...slugs.map((slug) => ({
      payload: { path: ["sourceId"], equals: slug },
    })),
  ];

  const candidates = await db.job.findMany({
    where: {
      active: true,
      ...(filters.length ? { OR: filters } : {}),
    },
    include: applyJobInclude,
    orderBy: { updatedAt: "desc" },
    take: filters.length ? 80 : 250,
  });
  const matched = candidates.find((row) => jobMatchesApplyUrl(row, url));
  if (matched) return matched;

  const recent = filters.length
    ? await db.job.findMany({
        where: { active: true },
        include: applyJobInclude,
        orderBy: { updatedAt: "desc" },
        take: 250,
      })
    : [];
  return recent.find((row) => jobMatchesApplyUrl(row, url)) || null;
}

async function findDraftForApplyUrl(url: string) {
  const { tokens } = needlesFromUrl(url);
  const drafts = await db.studioDraft.findMany({
    where: tokens.length
      ? { OR: tokens.map((token) => ({ jdUrl: { contains: token } })) }
      : undefined,
    orderBy: { updatedAt: "desc" },
    take: 80,
  });
  const matched = drafts.find((row) => urlsReferToSameJob(row.jdUrl, url));
  if (matched) return matched;
  const recent = await db.studioDraft.findMany({
    orderBy: { updatedAt: "desc" },
    take: 80,
  });
  return recent.find((row) => urlsReferToSameJob(row.jdUrl, url)) || null;
}

async function defaultLibraryId() {
  const preferred = await db.resumeLibraryItem.findFirst({
    where: { isDefault: true },
  });
  if (preferred && !isPlaceholderResumeText(preferred.plainText))
    return preferred.id;
  const readable = await db.resumeLibraryItem.findFirst({
    where: { plainText: { not: "" } },
    orderBy: { updatedAt: "desc" },
  });
  return readable?.id || preferred?.id || null;
}

async function descriptionForJob(
  job: { url: string; payload: unknown } | null,
  applyUrl: string,
  live: Job | null,
) {
  const stored = String(
    ((job?.payload || {}) as Partial<Job>).description || "",
  ).trim();
  if (stored.length >= 80) return { jdText: stored, jdUrl: job?.url || applyUrl };
  if (live?.description && live.description.trim().length >= 80)
    return { jdText: live.description.trim(), jdUrl: live.url || applyUrl };
  try {
    const scraped = await scrapeJobDescription(live?.url || job?.url || applyUrl);
    if (
      scraped.description.length >= 80 &&
      !looksLikeLinkedInTeaser(scraped.description)
    )
      return { jdText: scraped.description, jdUrl: scraped.url };
  } catch {
    /* try the apply URL next */
  }
  if (applyUrl !== (live?.url || job?.url)) {
    try {
      const scraped = await scrapeJobDescription(applyUrl);
      if (scraped.description.length >= 80)
        return { jdText: scraped.description, jdUrl: scraped.url };
    } catch {
      /* generation will fail with a clear error */
    }
  }
  return {
    jdText: stored || live?.description || "",
    jdUrl: live?.url || job?.url || applyUrl,
  };
}

async function generateDraftForJob(opts: {
  workspace: Pick<AppService, "action" | "hydrateLibraryResume">;
  job: ApplyJobRow;
  applyUrl: string;
  live: Job | null;
  portfolio: Portfolio;
}) {
  const key = opts.job.id;
  const existing = generating.get(key);
  if (existing) return existing;

  const work = (async () => {
    const libraryId = await defaultLibraryId();
    if (!libraryId)
      throw new BadRequestException(
        "Add a resume in Resume Studio, then open this apply page again.",
      );
    const library = await opts.workspace.hydrateLibraryResume(
      libraryId,
      opts.portfolio,
    );
    if (!library)
      throw new BadRequestException(
        "Add a resume in Resume Studio, then open this apply page again.",
      );
    const { jdText, jdUrl } = await descriptionForJob(
      opts.job,
      opts.applyUrl,
      opts.live,
    );
    if (jdText.trim().length < 80)
      throw new BadRequestException(
        "Could not load a full job description for this apply link.",
      );
    const result = (await opts.workspace.action("studio.enrich", {
      libraryResumeId: library.id,
      jdUrl,
      jdText,
    })) as { draft?: { id?: string } };
    const draftId = result?.draft?.id;
    if (!draftId)
      throw new BadRequestException(
        "Could not generate a tailored resume for this job.",
      );
    return db.studioDraft.update({
      where: { id: draftId },
      data: { jobId: opts.job.id, jdUrl },
    });
  })().finally(() => generating.delete(key));

  generating.set(key, work);
  return work;
}

async function persistLiveJob(
  live: Job,
  profile: Profile,
  modes: CareerMode[],
) {
  const job = await db.$transaction((tx) =>
    upsertDiscoveryJob(tx, live, profile, modes),
  );
  const existingApp = await db.application.findUnique({
    where: { jobId: job.id },
  });
  if (!existingApp) {
    await db.application.create({
      data: {
        jobId: job.id,
        stage: "Saved",
        contactEmail: live.contactEmail || null,
        events: {
          create: {
            type: "saved",
            note: "Saved from a manually opened apply link",
          },
        },
      },
    });
  }
  return loadJobById(job.id);
}

async function hintedJobFitsApplyUrl(
  hinted: ApplyJobRow,
  url: string,
  modes: CareerMode[],
  live: Job | null,
) {
  if (!url) return { fits: true, live };
  if (jobMatchesApplyUrl(hinted, url)) return { fits: true, live };
  const resolvedLive =
    live || (await fetchLiveApplyJob(url, modes).catch(() => null));
  if (!resolvedLive) return { fits: true, live: resolvedLive };
  const fits =
    companiesLikelySame(hinted.company, resolvedLive.company) &&
    titlesLikelySame(hinted.title, resolvedLive.title);
  return { fits, live: resolvedLive };
}

export async function resolveApplyAutofill(opts: {
  url: string;
  draftId?: string;
  jobId?: string;
  workspace: Pick<AppService, "action" | "hydrateLibraryResume">;
  profile: Profile;
  modes: CareerMode[];
  portfolio: Portfolio;
}) {
  const url = opts.url.trim();
  let live: Job | null = null;
  let job: ApplyJobRow | null = null;
  let draft = opts.draftId?.trim()
    ? await db.studioDraft.findUnique({ where: { id: opts.draftId.trim() } })
    : null;

  if (opts.jobId?.trim()) {
    const hinted = await loadJobById(opts.jobId.trim());
    if (hinted) {
      const check = await hintedJobFitsApplyUrl(
        hinted,
        url,
        opts.modes,
        live,
      );
      live = check.live;
      if (check.fits) job = hinted;
    }
  }

  if (!job && url) job = await findSavedJobForApplyUrl(url);

  if (!draft && job?.studioDrafts?.length) draft = job.studioDrafts[0];

  if (!job && !draft && url) {
    draft = await findDraftForApplyUrl(url);
    if (draft?.jobId) job = await loadJobById(draft.jobId);
  }

  if (!job && url) {
    live = live || (await fetchLiveApplyJob(url, opts.modes).catch(() => null));
    if (live) {
      job =
        (await findJobByCompanyTitle(live)) ||
        (await findSavedJobForApplyUrl(live.url));
      if (!job) job = await persistLiveJob(live, opts.profile, opts.modes);
    }
  }

  if (job) job = await preferTrackedSibling(job);
  if (job && url) job = await rememberApplyUrl(job, url);

  if (draft?.jobId && job && draft.jobId !== job.id) {
    draft = job.studioDrafts[0] || null;
  }
  if (!draft && job?.studioDrafts?.length) draft = job.studioDrafts[0];
  if (!draft && opts.draftId?.trim() && job) {
    draft = job.studioDrafts.find((item) => item.id === opts.draftId) || draft;
  }

  if (job && !draft) {
    if (!live && url)
      live = await fetchLiveApplyJob(url, opts.modes).catch(() => null);
    draft = await generateDraftForJob({
      workspace: opts.workspace,
      job,
      applyUrl: url || job.url,
      live,
      portfolio: opts.portfolio,
    });
    job = (await loadJobById(job.id)) || job;
  }

  return { job, draft, live };
}
