import {
  BadRequestException,
  Controller,
  Get,
  Inject,
  NotFoundException,
  Query,
} from "@nestjs/common";
import type { Portfolio, Profile } from "@jobnester/core";
import {
  jobUrlIdentityKeys,
  urlsReferToSameJob,
} from "@jobnester/core";
import { db } from "../../common/prisma.js";
import { apiOrigin } from "../../config/index.js";
import { AppService } from "../workspace/workspace.service.js";

function normalizeApplyUrl(raw: string) {
  try {
    const u = new URL(raw.trim());
    u.hash = "";
    for (const key of [...u.searchParams.keys()]) {
      if (/^(utm_|fbclid|gclid|mc_)/i.test(key)) u.searchParams.delete(key);
    }
    let out = u.toString();
    if (out.endsWith("/")) out = out.slice(0, -1);
    return out;
  } catch {
    return raw.trim().replace(/\/$/, "");
  }
}

function numericJobIds(raw: string) {
  return jobUrlIdentityKeys(raw)
    .filter((key) => key.startsWith("num:"))
    .map((key) => key.slice(4));
}

function withHttps(raw: string) {
  const value = raw.trim();
  if (!value) return "";
  return /^https?:\/\//i.test(value) ? value : `https://${value.replace(/^\/\//, "")}`;
}

function extractContacts(text: string) {
  const source = text || "";
  const linkedIn =
    source.match(
      /(?:https?:\/\/)?(?:www\.)?linkedin\.com\/in\/[A-Za-z0-9_%-]+\/?/i,
    )?.[0] || "";
  const github =
    source.match(
      /(?:https?:\/\/)?(?:www\.)?github\.com\/[A-Za-z0-9_-]+\/?/i,
    )?.[0] || "";
  const phone =
    source.match(/\+\d[\d\s().-]{7,}\d/)?.[0]?.replace(/\s+/g, " ").trim() || "";
  const country =
    source
      .match(/(?:^|\n)\s*([A-Za-z][A-Za-z .'-]{1,40}?)\s*\(UTC/i)?.[1]
      ?.trim() || "";
  const urls = source.match(
    /(?:https?:\/\/)?(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/[^\s|]*)?/gi,
  ) || [];
  const portfolio =
    urls.find(
      (url) =>
        !/linkedin\.com|github\.com|gmail\.com|google\.com/i.test(url),
    ) || "";
  return {
    linkedInUrl: withHttps(linkedIn),
    githubUrl: withHttps(github),
    portfolioUrl: withHttps(portfolio),
    phone,
    country,
    location: country,
  };
}

@Controller("api/extension")
export class ExtensionController {
  constructor(@Inject(AppService) private readonly workspace: AppService) {}

  @Get("autofill")
  async autofill(@Query("url") url?: string, @Query("draftId") draftId?: string) {
    if (!url?.trim() && !draftId?.trim())
      throw new BadRequestException("Provide url or draftId.");

    const owner = await this.workspace.owner();
    const profile = owner.profile as unknown as Profile;
    const portfolio = owner.portfolioDraft as unknown as Portfolio;

    const jobInclude = {
      application: true,
      studioDrafts: { orderBy: { updatedAt: "desc" as const }, take: 8 },
    };

    let job =
      url?.trim()
        ? await db.job.findFirst({
            where: { url: normalizeApplyUrl(url) },
            include: jobInclude,
          })
        : null;

    if (!job && url?.trim()) {
      const ids = numericJobIds(url);
      const idFilters = ids.flatMap((id) => [
        { url: { contains: id } },
        { studioDrafts: { some: { jdUrl: { contains: id } } } },
      ]);
      const candidates = await db.job.findMany({
        where: {
          active: true,
          ...(idFilters.length ? { OR: idFilters } : {}),
        },
        include: jobInclude,
        orderBy: { updatedAt: "desc" },
        take: idFilters.length ? 50 : 200,
      });
      job =
        candidates.find(
          (row) =>
            urlsReferToSameJob(row.url, url) ||
            row.studioDrafts.some((d) => urlsReferToSameJob(d.jdUrl, url)),
        ) || null;
    }

    let draft = draftId?.trim()
      ? await db.studioDraft.findUnique({ where: { id: draftId.trim() } })
      : null;

    if (!draft && job?.studioDrafts?.length) draft = job.studioDrafts[0];

    // Last resort: draft saved against a listing URL while the tab is on apply.
    if (!draft && !job && url?.trim()) {
      const ids = numericJobIds(url);
      const drafts = await db.studioDraft.findMany({
        where: ids.length
          ? { OR: ids.map((id) => ({ jdUrl: { contains: id } })) }
          : undefined,
        orderBy: { updatedAt: "desc" },
        take: 40,
      });
      draft =
        drafts.find((row) => urlsReferToSameJob(row.jdUrl, url)) || null;
      if (draft?.jobId) {
        job = await db.job.findUnique({
          where: { id: draft.jobId },
          include: jobInclude,
        });
      }
    }

    if (!draft && !job)
      throw new NotFoundException(
        "No saved job matches this apply URL. Save the role in Discover first, or open a Studio draft.",
      );

    const emailDraft = job?.application?.emailDraft as
      | { subject?: string; body?: string; coverLetter?: string }
      | null
      | undefined;

    const name = (profile.name || portfolio.name || "").trim();
    const parts = name.split(/\s+/).filter(Boolean);
    const firstName = parts[0] || "";
    const lastName = parts.slice(1).join(" ") || "";

    const drafts = job?.studioDrafts?.length
      ? job.studioDrafts
      : draft
        ? [draft]
        : [];

    const library = draft?.libraryResumeId
      ? await db.resumeLibraryItem.findUnique({
          where: { id: draft.libraryResumeId },
        })
      : await db.resumeLibraryItem.findFirst({
          where: { isDefault: true },
        });
    const extracted = extractContacts(
      [draft?.plainText, library?.plainText, portfolio.bio]
        .filter(Boolean)
        .join("\n"),
    );
    const country = profile.country || extracted.country || "";
    const historyHay = [
      library?.plainText,
      ...(profile.evidence || []).map(
        (item) => `${item.company} ${item.role} ${item.text}`,
      ),
    ]
      .filter(Boolean)
      .join("\n");
    const companyPattern = job?.company
      ? new RegExp(
          `\\b${job.company.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`,
          "i",
        )
      : null;
    const previouslyWorkedAtCompany =
      companyPattern && historyHay
        ? companyPattern.test(historyHay)
        : null;

    return {
      profile: {
        name,
        firstName,
        lastName,
        preferredName: firstName || name,
        contactEmail: profile.contactEmail || portfolio.email || "",
        phone: profile.phone || extracted.phone || "",
        portfolioUrl: profile.portfolioUrl || extracted.portfolioUrl || "",
        linkedInUrl: extracted.linkedInUrl,
        githubUrl: portfolio.github || extracted.githubUrl || "",
        headline: profile.headline || portfolio.headline || "",
        location: portfolio.location || extracted.location || country,
        country,
        previouslyWorkedAtCompany,
        needsSponsorship: profile.needsSponsorship ?? null,
        answerMemory: (profile.answerMemory || []).map((item) => ({
          key: item.key,
          label: item.label,
          value: item.value,
          kind: item.kind,
          updatedAt: item.updatedAt,
        })),
        answerMemoryIndex: Object.fromEntries(
          (profile.answerMemory || [])
            .filter((item) => item?.key && item?.value)
            .map((item) => [
              item.key,
              {
                key: item.key,
                label: item.label,
                value: item.value,
                kind: item.kind,
              },
            ]),
        ),
      },
      job: job
        ? {
            id: job.id,
            title: job.title,
            company: job.company,
            url: job.url,
            location: job.location,
          }
        : null,
      application: job?.application
        ? {
            id: job.application.id,
            stage: job.application.stage,
            coverLetter: emailDraft?.coverLetter || "",
            emailSubject: emailDraft?.subject || "",
            emailBody: emailDraft?.body || "",
          }
        : null,
      draft: draft
        ? {
            draftId: draft.id,
            name: draft.name,
            plainText: draft.plainText.slice(0, 4000),
            libraryResumeId: draft.libraryResumeId,
            jdUrl: draft.jdUrl,
            pdfUrl: `${apiOrigin}/api/studio/drafts/${draft.id}/download?format=pdf`,
            docxUrl: `${apiOrigin}/api/studio/drafts/${draft.id}/download?format=docx`,
            studioUrl: `/studio?draft=${encodeURIComponent(draft.id)}`,
          }
        : null,
      drafts: drafts.map((d) => ({
        draftId: d.id,
        name: d.name,
        updatedAt: d.updatedAt.toISOString(),
        pdfUrl: `${apiOrigin}/api/studio/drafts/${d.id}/download?format=pdf`,
        docxUrl: `${apiOrigin}/api/studio/drafts/${d.id}/download?format=docx`,
      })),
      webOrigin: process.env.WEB_ORIGIN || "http://localhost:3000",
    };
  }
}
