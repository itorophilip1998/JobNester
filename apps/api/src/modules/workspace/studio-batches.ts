import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from "@nestjs/common";
import type { Prisma, StudioBatchItem as DbItem } from "@prisma/client";
import {
  canonicalUrl,
  fingerprint,
  matchAll,
  type CareerMode,
  type Job,
  type Profile,
  type StructuredResume,
  type StudioBatch,
  type StudioBatchStatus,
} from "@jobnester/core";
import { db, json } from "../../common/prisma.js";
import { queue } from "../../common/queue.js";
import { looksLikeLinkedInTeaser } from "../../documents/jd-scrape.js";
import { descriptionSimilarity } from "../../../../worker/src/collectors.js";

export interface DiscoveryPosting
  extends
    Pick<
      Job,
      | "company"
      | "title"
      | "location"
      | "url"
      | "description"
      | "source"
      | "sourceId"
    >,
    Partial<
      Pick<
        Job,
        | "remote"
        | "workplaceType"
        | "countries"
        | "worldwide"
        | "salary"
        | "salaryMin"
        | "employment"
        | "technologies"
        | "contactEmail"
        | "postedAt"
      >
    > {}

const pending = ["queued", "running"];

export async function upsertDiscoveryJob(
  tx: Prisma.TransactionClient,
  row: DiscoveryPosting,
  profile: Profile,
  modes: CareerMode[],
) {
  const url = canonicalUrl(row.url);
  const provider = row.source || "Manual";
  const sourceId = row.sourceId || crypto.randomUUID();
  const existing = await tx.job.findUnique({ where: { url } });
  if (existing) return existing;
  const sighting = await tx.sourceRecord.findUnique({
    where: { provider_externalId: { provider, externalId: sourceId } },
    include: { job: true },
  });
  if (sighting) return sighting.job;
  const now = new Date().toISOString();
  const payload = matchAll(
    {
      id: "",
      company: row.company,
      title: row.title,
      url,
      location: row.location || "Not specified",
      description: row.description,
      remote: !!row.remote,
      workplaceType: row.workplaceType,
      countries: row.countries || [],
      worldwide: !!row.worldwide,
      salary: row.salary || "Not disclosed",
      salaryMin: row.salaryMin ?? null,
      employment: row.employment || "Not specified",
      technologies: row.technologies || [],
      contactEmail: row.contactEmail || null,
      source: provider,
      sourceId,
      postedAt: row.postedAt || now,
      discoveredAt: now,
      active: true,
      viewed: false,
      hidden: false,
      matches: {},
    },
    profile,
    modes,
  );
  const fp = fingerprint(payload);
  const lookalikes = await tx.job.findMany({
    where: { fingerprint: fp },
    take: 20,
  });
  const twin = lookalikes.find((job) => {
    const old = job.payload as unknown as Job;
    return (
      descriptionSimilarity(old.description || "", payload.description || "") >
      0.95
    );
  });
  if (twin) {
    await tx.sourceRecord.upsert({
      where: {
        provider_externalId: { provider, externalId: sourceId },
      },
      update: { jobId: twin.id, lastSeen: new Date() },
      create: { provider, externalId: sourceId, jobId: twin.id },
    });
    return twin;
  }
  return tx.job.upsert({
    where: { url },
    update: {},
    create: {
      company: payload.company,
      title: payload.title,
      location: payload.location,
      url,
      fingerprint: fp,
      payload: json(payload),
      sightings: { create: { provider, externalId: sourceId } },
    },
  });
}

export function studioBatchQueueKey(item: Pick<DbItem, "id" | "revision">) {
  return `studio-${item.id}-${item.revision}`;
}

export async function enqueueStudioBatch(
  items: Pick<DbItem, "id" | "revision" | "status">[],
) {
  const pendingItems = items.filter((item) => item.status === "queued");
  if (!pendingItems.length) return;
  await queue.addBulk(
    pendingItems.map((item) => ({
      name: "studio-batch",
      data: { itemId: item.id, revision: item.revision },
      opts: { jobId: studioBatchQueueKey(item) },
    })),
  );
}

export async function getStudioBatch(
  batchId?: string,
): Promise<StudioBatch | null> {
  const batch = await db.studioBatch.findFirst({
    where: batchId ? { id: batchId } : undefined,
    orderBy: { createdAt: "desc" },
    include: { items: { orderBy: { id: "asc" } } },
  });
  if (!batch) return null;
  const applications = await db.application.findMany({
    where: { jobId: { in: batch.items.map((item) => item.jobId) } },
    select: { jobId: true },
  });
  const saved = new Set(applications.map((entry) => entry.jobId));
  return {
    id: batch.id,
    libraryResumeId: batch.libraryResumeId,
    items: batch.items.map((item) => {
      const deleted = item.status === "ready" && !item.draftId;
      return {
        id: item.id,
        job: {
          ...(item.posting as unknown as Job),
          id: item.jobId,
          description: item.description,
        },
        status: (deleted ? "failed" : item.status) as StudioBatchStatus,
        message: deleted ? "The previous draft was deleted." : item.message,
        draftId: item.draftId,
        saved: saved.has(item.jobId),
      };
    }),
  };
}

export async function startStudioBatch(input: {
  requestId: string;
  libraryResumeId: string;
  source: StructuredResume;
  jobs: DiscoveryPosting[];
  regenerate: boolean;
  profile: Profile;
  modes: CareerMode[];
}) {
  const items = await db.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(12012)`;
      const existing = await tx.studioBatch.findUnique({
        where: { id: input.requestId },
        include: { items: true },
      });
      if (existing) return existing.items;
      if (
        await tx.studioBatchItem.count({ where: { status: { in: pending } } })
      )
        throw new ConflictException(
          "A resume batch is still running. Wait for it to finish before starting another.",
        );
      const batch = await tx.studioBatch.create({
        data: {
          id: input.requestId,
          libraryResumeId: input.libraryResumeId,
          source: json(input.source),
        },
      });
      const created: DbItem[] = [];
      const seen = new Set<string>();
      for (const row of input.jobs) {
        const job = await upsertDiscoveryJob(
          tx,
          row,
          input.profile,
          input.modes,
        );
        if (seen.has(job.id)) continue;
        seen.add(job.id);
        const draft = input.regenerate
          ? null
          : await tx.studioDraft.findFirst({
              where: { jobId: job.id },
              orderBy: { createdAt: "desc" },
              select: { id: true },
            });
        const needsDescription = !usableDescription(row.description, row.url);
        created.push(
          await tx.studioBatchItem.create({
            data: {
              batchId: batch.id,
              jobId: job.id,
              posting: json({
                ...(job.payload as unknown as Job),
                ...row,
                url: canonicalUrl(row.url),
                id: job.id,
              }),
              description: row.description,
              draftId: draft?.id,
              status: draft
                ? "ready"
                : needsDescription
                  ? "needs-description"
                  : "queued",
              message: draft
                ? ""
                : needsDescription
                  ? "Paste the full job description to generate a resume."
                  : "",
            },
          }),
        );
      }
      return created;
    },
    { timeout: 20000 },
  );
  // The worker also dispatches durable queued rows when Redis becomes available.
  void enqueueStudioBatch(items).catch(() => {});
  return getStudioBatch(input.requestId);
}

function usableDescription(description: string, url: string) {
  return (
    description.trim().length >= 80 &&
    (!/(^|\.)linkedin\.com$/i.test(new URL(url).hostname) ||
      !looksLikeLinkedInTeaser(description))
  );
}

export async function retryStudioBatchItem(
  itemId: string,
  description?: string,
  regenerate = false,
) {
  const item = await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(12012)`;
    const current = await tx.studioBatchItem.findUnique({
      where: { id: itemId },
      include: { job: true },
    });
    if (!current) throw new NotFoundException("Resume batch item not found.");
    if (
      pending.includes(current.status) ||
      (current.status === "ready" && current.draftId && !regenerate)
    )
      return current;
    const jd = description ?? current.description;
    if (
      !description &&
      current.status === "needs-description" &&
      !usableDescription(jd, current.job.url)
    )
      throw new BadRequestException(
        "Paste the full job description before retrying.",
      );
    if (
      await tx.studioBatchItem.count({
        where: { batchId: { not: current.batchId }, status: { in: pending } },
      })
    )
      throw new ConflictException(
        "Wait for the active resume batch to finish before retrying this row.",
      );
    return tx.studioBatchItem.update({
      where: { id: current.id },
      data: {
        description: jd,
        status: "queued",
        message: "",
        revision: { increment: 1 },
      },
    });
  });
  void enqueueStudioBatch([item]).catch(() => {});
  return getStudioBatch(item.batchId);
}
