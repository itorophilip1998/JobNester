import {
  BadRequestException,
  Controller,
  Get,
  Inject,
  NotFoundException,
  Query,
} from "@nestjs/common";
import type { CareerMode, Job, Portfolio, Profile } from "@jobnester/core";
import {
  composeCoverLetter,
  composeResume,
  isWeakCoverLetter,
  modes as defaultModes,
} from "@jobnester/core";
import { db } from "../../common/prisma.js";
import { apiOrigin } from "../../config/index.js";
import { AppService } from "../workspace/workspace.service.js";
import { applyJobInclude, resolveApplyAutofill } from "./apply-match.js";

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

function jobFromRow(job: {
  id: string;
  company: string;
  title: string;
  location: string;
  url: string;
  payload: unknown;
}): Job {
  const payload = (job.payload || {}) as Partial<Job>;
  return {
    id: job.id,
    company: job.company,
    title: job.title,
    location: job.location,
    url: job.url,
    remote: !!payload.remote,
    workplaceType: payload.workplaceType,
    countries: payload.countries || [],
    worldwide: !!payload.worldwide,
    salary: payload.salary || "",
    salaryMin: payload.salaryMin ?? null,
    employment: payload.employment || "",
    technologies: payload.technologies || [],
    description: payload.description || "",
    contactEmail: payload.contactEmail || null,
    source: payload.source || "",
    sourceId: payload.sourceId || "",
    postedAt: payload.postedAt || "",
    discoveredAt: payload.discoveredAt || "",
    active: payload.active ?? true,
    viewed: payload.viewed ?? false,
    hidden: payload.hidden ?? false,
    matches: payload.matches || {},
  };
}

function fallbackCoverLetter(
  name: string,
  title: string,
  company: string,
  resumeText: string,
  profile?: Profile,
) {
  return composeCoverLetter({
    name: name || profile?.name || "Candidate",
    headline: profile?.headline || "",
    skills: profile?.skills || [],
    evidence: profile?.evidence || [],
    resumeText,
    job: { title, company, description: "" },
  });
}

async function resolveCoverLetter(opts: {
  existing?: string;
  job: {
    id: string;
    company: string;
    title: string;
    location: string;
    url: string;
    payload: unknown;
  } | null;
  profile: Profile;
  modes: CareerMode[];
  resumeText: string;
}) {
  const existing = (opts.existing || "").trim();
  const jobMeta = opts.job
    ? { title: opts.job.title, company: opts.job.company }
    : undefined;
  if (existing && !isWeakCoverLetter(existing, jobMeta)) return existing;
  if (opts.job) {
    const stored = await db.resume.findFirst({
      where: { jobId: opts.job.id },
      orderBy: { createdAt: "desc" },
      select: { coverLetter: true },
    });
    if (
      stored?.coverLetter?.trim() &&
      !isWeakCoverLetter(stored.coverLetter, jobMeta)
    )
      return stored.coverLetter.trim();
    try {
      const mode = opts.modes[0] || defaultModes[0];
      if (mode && opts.profile.confirmed && opts.profile.evidence?.length) {
        const composed = composeResume(
          opts.profile,
          jobFromRow(opts.job),
          mode,
        ).coverLetter;
        if (!isWeakCoverLetter(composed, jobMeta) && !opts.resumeText.trim())
          return composed;
        return composeCoverLetter({
          name: opts.profile.name || "",
          headline: opts.profile.headline || "",
          skills: opts.profile.skills || [],
          evidence: opts.profile.evidence || [],
          resumeText: opts.resumeText,
          job: jobFromRow(opts.job),
        });
      }
    } catch {
      /* fall through to resume-text letter */
    }
    return fallbackCoverLetter(
      opts.profile.name || "",
      opts.job.title,
      opts.job.company,
      opts.resumeText,
      opts.profile,
    );
  }
  return "";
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
  async autofill(
    @Query("url") url?: string,
    @Query("draftId") draftId?: string,
    @Query("jobId") jobId?: string,
  ) {
    if (!url?.trim() && !draftId?.trim() && !jobId?.trim())
      throw new BadRequestException("Provide url, draftId, or jobId.");

    const owner = await this.workspace.owner();
    const profile = owner.profile as unknown as Profile;
    const portfolio = owner.portfolioDraft as unknown as Portfolio;

    let job =
      url?.trim()
        ? await db.job.findFirst({
            where: { url: normalizeApplyUrl(url) },
            include: applyJobInclude,
          })
        : null;
    let draft = draftId?.trim()
      ? await db.studioDraft.findUnique({ where: { id: draftId.trim() } })
      : null;

    if (url?.trim() || jobId?.trim()) {
      const resolved = await resolveApplyAutofill({
        url: url?.trim() ? normalizeApplyUrl(url) : "",
        draftId: draftId?.trim() || undefined,
        jobId: jobId?.trim() || undefined,
        workspace: this.workspace,
        profile,
        modes: (owner.modes as unknown as CareerMode[]) || [],
        portfolio,
      });
      job = resolved.job || job;
      draft = resolved.draft || draft;
    } else if (draft?.jobId) {
      job = await db.job.findUnique({
        where: { id: draft.jobId },
        include: applyJobInclude,
      });
    }

    if (!draft && job?.studioDrafts?.length) draft = job.studioDrafts[0];

    if (!draft && !job)
      throw new NotFoundException(
        "Could not match this apply URL to a job. Open a Greenhouse, Lever, or Ashby apply page and try again.",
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

    const coverLetter = await resolveCoverLetter({
      existing: emailDraft?.coverLetter || "",
      job,
      profile,
      modes: (owner.modes as unknown as CareerMode[]) || [],
      resumeText: draft?.plainText || library?.plainText || "",
    });

    if (
      job?.application &&
      coverLetter &&
      (isWeakCoverLetter(emailDraft?.coverLetter || "", {
        title: job.title,
        company: job.company,
      }) ||
        !emailDraft?.coverLetter?.trim())
    ) {
      await db.application.update({
        where: { id: job.application.id },
        data: {
          emailDraft: {
            subject: emailDraft?.subject || "",
            body: emailDraft?.body || "",
            coverLetter,
          },
        },
      });
    }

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
        usWorkAuthorized: profile.usWorkAuthorized ?? null,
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
      coverLetter,
      application: job?.application
        ? {
            id: job.application.id,
            stage: job.application.stage,
            coverLetter,
            emailSubject: emailDraft?.subject || "",
            emailBody: emailDraft?.body || "",
          }
        : coverLetter
          ? {
              id: "",
              stage: "Saved",
              coverLetter,
              emailSubject: "",
              emailBody: "",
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
