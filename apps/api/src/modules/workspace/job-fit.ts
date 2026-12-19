import {
  scoreAtsFit,
  urlsReferToSameJob,
  type CareerMode,
  type CvFit,
  type Job,
  type Profile,
} from "@jobnester/core";
import { z } from "zod";
import { db, json } from "../../common/prisma.js";
import { aiRequest } from "../../ai/ai-client.js";

const fitSchema = z.object({
  score: z.number(),
  reasons: z.array(z.string()),
  gaps: z.array(z.string()),
  strengths: z.array(z.string()),
  method: z.string().optional(),
});

function fallbackFit(cvText: string, job: Job): CvFit {
  const ats = scoreAtsFit(
    cvText,
    `${job.title}\n${job.company}\n${job.description || ""}`,
  );
  return {
    score: ats.score,
    reasons: ats.matched.length
      ? [`Tailored resume covers ${ats.matched.slice(0, 6).join(", ")}.`]
      : ["Limited keyword overlap with the tailored resume."],
    gaps: ats.missing.slice(0, 6),
    strengths: ats.matched.slice(0, 5),
    method: "keyword",
  };
}

export async function findJobIdForResume(opts: {
  jobId?: string | null;
  jdUrl?: string | null;
}) {
  if (opts.jobId) return opts.jobId;
  const url = (opts.jdUrl || "").trim();
  if (!url) return "";
  const exact = await db.job.findUnique({
    where: { url },
    select: { id: true },
  });
  if (exact) return exact.id;
  const jobs = await db.job.findMany({
    select: { id: true, url: true },
    take: 2000,
    orderBy: { updatedAt: "desc" },
  });
  return jobs.find((job) => urlsReferToSameJob(job.url, url))?.id || "";
}

/** Recalculate CV fit for one job against a generated resume. */
export async function refitJobFromResume(opts: {
  jobId: string;
  cvText: string;
  profile?: Profile;
  modes: CareerMode[];
  useAi?: boolean;
}) {
  const cvText = (opts.cvText || "").trim();
  if (!opts.jobId || cvText.length < 40) return null;
  const row = await db.job.findUnique({ where: { id: opts.jobId } });
  if (!row) return null;
  const payload = {
    ...(row.payload as unknown as Job),
    id: row.id,
    company: row.company,
    title: row.title,
    location: row.location,
    url: row.url,
    description:
      (row.payload as unknown as Job).description ||
      `${row.title}\n${row.company}`,
  };
  let fit = fallbackFit(cvText, payload);
  try {
    fit = (await aiRequest(
      "/v1/jobs/fit",
      {
        cvText,
        job: {
          title: payload.title,
          company: payload.company,
          description: payload.description,
          technologies: payload.technologies,
        },
        useAi: opts.useAi !== false,
      },
      fitSchema,
    )) as CvFit;
  } catch {
    /* keep keyword ATS fallback */
  }
  const matches = { ...(payload.matches || {}) };
  for (const mode of opts.modes) {
    const base = matches[mode.id] || {
      score: 0,
      eligibility: "Needs verification" as const,
      reasons: [],
      gaps: [],
    };
    matches[mode.id] = { ...base, cvFit: fit };
  }
  await db.job.update({
    where: { id: row.id },
    data: { payload: json({ ...payload, matches }) },
  });
  return fit;
}

export async function refitDraftResume(
  draft: { jobId?: string | null; jdUrl?: string | null },
  cvText: string,
  useAi = true,
) {
  const owner = await db.owner.findUnique({ where: { id: "owner" } });
  if (!owner) return null;
  const jobId = await findJobIdForResume({
    jobId: draft.jobId,
    jdUrl: draft.jdUrl,
  });
  if (!jobId) return null;
  return refitJobFromResume({
    jobId,
    cvText,
    profile: owner.profile as unknown as Profile,
    modes: owner.modes as unknown as CareerMode[],
    useAi,
  });
}
