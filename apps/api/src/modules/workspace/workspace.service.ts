import {
  Injectable,
  BadRequestException,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import {
  emptyState,
  DISCOVER_STUDIO_BATCH_LIMIT,
  clampDailyTarget,
  canConfirmProfile,
  matchAll,
  canonicalUrl,
  fingerprint,
  stages,
  portfolioDefaults,
  normalizeSectionOrder,
  masterCvText,
  rankDiscoverJobs,
  type AppState,
  type Job,
  type Profile,
  type Portfolio,
  type CareerMode,
  type Settings,
  type CvFit,
  type WorkplaceType,
  type PostedWithin,
  type Source,
  type StructuredResume,
  isAllowedGeminiModel,
  ALLOWED_GEMINI_MODELS,
  AI_PROVIDERS,
  isAiProvider,
  isAllowedAiModel,
  defaultModelForProvider,
  type AiProvider,
  structuredFromPlainText,
  plainTextFromStructured,
  applyBoldTerms,
  extractAtsKeywords,
  scoreAtsFit,
  weaveAtsKeywords,
  ensureAtsCoverage,
  tailorStudioResumeForJob,
  mergeAnswerMemory,
  answerMemoryKey,
  type AnswerMemoryItem,
} from "@jobnester/core";
import { seal, unseal } from "../../common/security.js";
import { db, json } from "../../common/prisma.js";
import { queue } from "../../common/queue.js";
import { aiRequest, ownerAiConfigured } from "../../ai/ai-client.js";
import { crawlBoards } from "./discovery-crawl.js";
import { getStudioBatch, retryStudioBatchItem, startStudioBatch, upsertDiscoveryJob } from "./studio-batches.js";
import {
  looksLikeLinkedInTeaser,
  scrapeJobDescription,
} from "../../documents/jd-scrape.js";
import {
  extractCvFromBuffer,
  isPlaceholderResumeText,
} from "../../documents/portfolio-import.js";
import { localAsset } from "../assets/assets.js";
import { randomBytes } from "node:crypto";
import { apiOrigin } from "../../config/index.js";
import {
  CURATED_BOARDS,
  STARTER_SOURCES,
  boardsNotIn,
  humanizeBoard,
  isAggregatorHost,
  isSearchableAggregatorHost,
  extractCareerUrls,
  parseBoardUrl,
  parseSearchSource,
  toCrawlSource,
  uniqueBoards,
  type BoardSpec,
} from "../../boards/board-sources.js";
import { resolveCareerBoard } from "../../boards/career-resolve.js";
import { findJobIdForResume, refitDraftResume } from "./job-fit.js";
import {
  findJobsByCompanyTitle,
  findSavedJobForApplyUrl,
} from "../extension/apply-match.js";

function assetIdFromUrl(url: string) {
  const m = String(url || "").match(/\/api\/public\/assets\/([a-f0-9-]{36})/i);
  return m?.[1] || "";
}
const geminiModel = z
  .string()
  .refine((m) => isAllowedGeminiModel(m), {
    message: `Model must be one of: ${ALLOWED_GEMINI_MODELS.join(", ")}`,
  });
const aiProvider = z.enum(AI_PROVIDERS);

async function ensureStarterSources() {
  const count = await db.source.count();
  if (count > 0) return false;
  for (const source of STARTER_SOURCES) {
    await db.source.upsert({
      where: {
        provider_board: { provider: source.provider, board: source.board },
      },
      update: { enabled: true, company: source.company },
      create: { ...source, enabled: true },
    });
  }
  return true;
}

async function upsertBoardSpecs(
  specs: BoardSpec[],
  enabled = true,
): Promise<BoardSpec[]> {
  const added: BoardSpec[] = [];
  for (const source of uniqueBoards(specs)) {
    const existing = await db.source.findUnique({
      where: {
        provider_board: { provider: source.provider, board: source.board },
      },
    });
    if (existing) {
      if (enabled && !existing.enabled) {
        await db.source.update({
          where: { id: existing.id },
          data: { enabled: true, company: source.company },
        });
        added.push(source);
      }
      continue;
    }
    await db.source.create({ data: { ...source, enabled } });
    added.push(source);
  }
  return added;
}

/** Enabled DB sources plus curated/AI boards so Discover can search beyond the user’s list. */
async function sourcesForDiscoveryCrawl(opts: {
  title?: string;
  prompt?: string;
  expandWithAi?: boolean;
  extraLimit?: number;
  /** When defined, crawl only these saved sources (no curated expansion). */
  sourceIds?: string[];
}): Promise<{ sources: Source[]; expanded: BoardSpec[] }> {
  const rows = await db.source.findMany();
  if (opts.sourceIds !== undefined) {
    const wanted = new Set(opts.sourceIds);
    const selected = rows
      .filter((s) => wanted.has(s.id))
      .map(
        (s) =>
          ({
            id: s.id,
            provider: s.provider as Source["provider"],
            board: s.board,
            company: s.company,
            enabled: s.enabled,
            lastRun: s.lastRun?.toISOString() || null,
            lastError: s.lastError,
          }) satisfies Source,
      );
    return { sources: selected, expanded: [] };
  }
  const enabled = rows.filter((s) => s.enabled);
  const mappedEnabled = enabled.map(
    (s) =>
      ({
        id: s.id,
        provider: s.provider as Source["provider"],
        board: s.board,
        company: s.company,
        enabled: s.enabled,
        lastRun: s.lastRun?.toISOString() || null,
        lastError: s.lastError,
      }) satisfies Source,
  );

  const have = rows.map((s) => ({
    provider: s.provider,
    board: s.board,
  }));
  const extraLimit = opts.extraLimit ?? 12;
  let expanded = boardsNotIn(CURATED_BOARDS, have, extraLimit);

  // Optional AI expansion (Settings uses this; Discover crawl stays curated-fast).
  if (opts.expandWithAi) {
    try {
      const suggested = await aiRequest(
        "/v1/jobs/suggest-sources",
        {
          count: extraLimit,
          title: opts.title || "",
          prompt: opts.prompt || "",
          exclude: [
            ...have,
            ...expanded.map((e) => ({
              provider: e.provider,
              board: e.board,
            })),
          ],
          useAi: true,
        },
        z.object({
          sources: z.array(
            z.object({
              company: z.string(),
              provider: z.enum(["greenhouse", "lever", "ashby"]),
              board: z.string(),
              url: z.string().optional(),
            }),
          ),
          method: z.string().optional(),
        }),
      );
      const aiSpecs = (suggested.sources || []).map((s) => ({
        company: s.company,
        provider: s.provider,
        board: s.board,
      }));
      expanded = uniqueBoards([
        ...expanded,
        ...boardsNotIn(aiSpecs, [...have, ...expanded], extraLimit),
      ]).slice(0, extraLimit);
    } catch {
      /* curated extras stand */
    }
  }

  // Persist expanded boards so Settings shows them and future scans can use them.
  if (expanded.length) await upsertBoardSpecs(expanded, true);

  const ephemeral = expanded.map((spec) => toCrawlSource(spec));
  const byKey = new Map<string, Source>();
  for (const s of [...mappedEnabled, ...ephemeral]) {
    byKey.set(`${s.provider}:${s.board}`.toLowerCase(), s);
  }
  return { sources: [...byKey.values()], expanded };
}
export { db, json } from "../../common/prisma.js";
export { queue } from "../../common/queue.js";
const postedWithin = z.enum(["any", "24h", "3d", "7d", "30d"]);
const id = z.string().min(1).max(200);
const profileText = z.string().trim().max(200);
const short = profileText.min(1);
const optional = z.string().max(5000).default("");
const httpUrl = z
  .url()
  .refine((s) => /^https?:\/\//i.test(s), "Only HTTP(S) URLs are supported")
  .refine((s) => {
    const u = new URL(s);
    return !u.username && !u.password;
  }, "URLs cannot contain credentials");
const optionalUrl = z.union([z.literal(""), httpUrl]);
const evidence = z.object({
  id,
  company: short,
  role: short,
  start: short,
  end: short,
  text: z.string().trim().min(1).max(10000),
});
const timezone = z
  .string()
  .trim()
  .transform((value) => value || "UTC")
  .refine((s) => {
    try {
      new Intl.DateTimeFormat("en", { timeZone: s });
      return true;
    } catch {
      return false;
    }
  }, "Invalid timezone");
const country = z
  .string()
  .trim()
  .max(100)
  .refine((s) => {
    if (!s) return true;
    const regions = new Intl.DisplayNames(["en"], { type: "region" });
    for (let a = 65; a <= 90; a++)
      for (let b = 65; b <= 90; b++) {
        const code = String.fromCharCode(a, b);
        if (regions.of(code)?.toLowerCase() === s.toLowerCase()) return true;
      }
    return false;
  }, "Use the English country name, e.g. United Kingdom or Canada");
export const profileSchema = z
  .object({
    name: profileText,
    headline: profileText,
    country,
    timezone,
    skills: z.array(short).max(100),
    evidence: z
      .array(
        evidence.extend({
          company: profileText,
          role: profileText,
          start: profileText,
          end: profileText,
          text: z.string().trim().max(10000),
        }),
      )
      .max(100),
    confirmed: z.boolean(),
    salaryMin: z.number().min(0).max(10000000),
    employment: short,
    usWorkAuthorized: z.boolean().optional().default(false),
    needsSponsorship: z.boolean().optional().default(false),
    contactEmail: z.union([z.literal(""), z.email()]).optional(),
    phone: z.string().max(50).optional(),
    portfolioUrl: optionalUrl.optional(),
    answerMemory: z
      .array(
        z.object({
          key: z.string().trim().min(1).max(120),
          label: z.string().trim().min(1).max(200),
          value: z.string().trim().min(1).max(2000),
          kind: z.enum(["text", "yesno", "select"]).default("text"),
          updatedAt: z.string().max(40),
        }),
      )
      .max(80)
      .optional(),
  })
  .refine(
    (p) => !p.confirmed || canConfirmProfile(p),
    "Confirming your profile requires a name and complete experience details",
  );
const portfolioSection = z.enum([
  "work",
  "about",
  "education",
  "resume",
  "certifications",
  "contact",
]);
export const portfolioSchema = z.object({
  layout: z.enum(["studio", "editorial"]).default("studio"),
  accentColor: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .default("#b39af3"),
  motion: z.enum(["none", "subtle", "expressive"]).default("subtle"),
  heroHeading: z
    .string()
    .max(200)
    .default("Thoughtful software.\nMeaningful impact."),
  avatar: optionalUrl.default(""),
  sections: z
    .object({
      work: z.boolean(),
      about: z.boolean(),
      education: z.boolean().default(true),
      resume: z.boolean(),
      certifications: z.boolean(),
      contact: z.boolean(),
    })
    .default({
      work: true,
      about: true,
      education: true,
      resume: true,
      certifications: true,
      contact: true,
    }),
  sectionOrder: z
    .array(portfolioSection)
    .min(5)
    .max(6)
    .transform((a) => normalizeSectionOrder(a))
    .default([
      "work",
      "about",
      "education",
      "resume",
      "certifications",
      "contact",
    ]),
  resume: z.object({ url: optionalUrl, name: z.string().max(200) }).optional(),
  certifications: z
    .array(
      z.object({
        id,
        name: short,
        issuer: z.string().max(200),
        issuedAt: z.string().max(100),
        credentialUrl: optionalUrl,
        image: optionalUrl,
        description: z.string().max(5000),
        documentType: z.enum(["image", "pdf"]).optional(),
      }),
    )
    .max(100)
    .default([]),
  education: z
    .array(
      z.object({
        id,
        school: short,
        degree: z.string().max(200),
        field: z.string().max(200),
        start: z.string().max(200),
        end: z.string().max(200),
        location: z.string().max(200),
        highlights: z.string().max(5000),
      }),
    )
    .max(40)
    .default([]),
  name: short,
  headline: short,
  bio: z.string().max(10000),
  email: z.union([z.literal(""), z.email()]),
  github: optionalUrl,
  location: z.string().max(200),
  skills: z.array(short).max(100),
  projects: z
    .array(
      z.object({
        id,
        title: short,
        description: z.string().max(20000),
        tags: z.array(short).max(30),
        url: optionalUrl,
        image: optionalUrl,
        video: optionalUrl.optional(),
        repositoryUrl: optionalUrl.optional(),
      }),
    )
    .max(50),
  experience: z
    .array(
      evidence.extend({
        start: z.string().max(200),
        end: z.string().max(200),
        text: z.string().max(10000),
      }),
    )
    .max(100),
  published: z.boolean(),
  publicResumeId: id.nullable(),
});
/** Mirror Master CV experience/skills into the matching profile. */
export function syncProfileFromPortfolio(
  profile: Profile,
  draft: Portfolio,
): Profile {
  const evidence = draft.experience
    .filter((e) => e.company?.trim() && e.role?.trim())
    .map((e) => ({
      id: e.id,
      company: e.company,
      role: e.role,
      start: e.start || "",
      end: e.end || "",
      text: e.text.trim() || `${e.role} at ${e.company}`,
    }));
  return {
    ...profile,
    name: draft.name || profile.name,
    headline: draft.headline || profile.headline,
    skills: draft.skills.length ? draft.skills : profile.skills,
    evidence: evidence.length ? evidence : profile.evidence,
    contactEmail: draft.email || profile.contactEmail,
    confirmed: evidence.length ? true : profile.confirmed,
  };
}
const discoveryPosting = z.object({
  company: short,
  title: short,
  location: z.string().max(200).default("Not specified"),
  url: httpUrl,
  description: z.string().max(50000),
  remote: z.boolean().optional(),
  workplaceType: z.enum(["remote", "hybrid", "onsite"]).optional(),
  countries: z.array(z.string().max(100)).max(40).optional(),
  worldwide: z.boolean().optional(),
  salary: z.string().max(200).optional(),
  salaryMin: z.number().nullable().optional(),
  employment: z.string().max(100).optional(),
  technologies: z.array(z.string().max(100)).max(100).optional(),
  contactEmail: z.union([z.literal(""), z.email()]).nullable().optional(),
  source: z.string().max(100),
  sourceId: z.string().max(300),
  postedAt: z.string().max(50).optional(),
});

const schemas: Record<string, z.ZodType> = {
  "profile.save": profileSchema,
  "mode.save": z.object({
    id,
    name: short,
    short,
    color: z.string().regex(/^#[a-fA-F0-9]{6}$/),
    keywords: z.array(short).max(50),
    titles: z.array(short).min(1).max(30),
    weights: z
      .object({
        skills: z.number().min(0).max(100),
        title: z.number().min(0).max(100),
        evidence: z.number().min(0).max(100),
      })
      .refine(
        (w) => w.skills + w.title + w.evidence === 100,
        "Weights must total 100",
      )
      .optional(),
  }),
  "job.save": z.object({ id }),
  "job.hide": z.object({ id }),
  "job.view": z.object({ id }),
  "job.apply": z.object({ id }),
  "job.import": z.object({
    url: httpUrl,
    company: short,
    title: short,
    location: z.string().max(200).default("Not specified"),
    description: z.string().min(10).max(50000),
  }),
  "application.log": z.object({
    url: httpUrl,
    company: short,
    title: short,
    location: z.string().max(200).default("Not specified"),
    appliedAt: z.string().trim().max(40).optional(),
  }),
  "discovery.search": z.object({
    title: z.string().trim().min(1).max(200).default("Fullstack Engineer"),
    workplace: z.enum(["remote", "hybrid", "onsite"]).default("remote"),
    prompt: z.string().max(4000).default(""),
    postedWithin: postedWithin.default("7d"),
    modeId: id.optional(),
  }),
  "discovery.rank": z.object({
    title: z.string().trim().min(1).max(200).default("Fullstack Engineer"),
    workplace: z.enum(["remote", "hybrid", "onsite"]).default("remote"),
    postedWithin: postedWithin.default("7d"),
    modeId: id.optional(),
  }),
  "discovery.crawl": z.object({
    title: z.string().trim().min(1).max(200).default("Fullstack Engineer"),
    workplace: z.enum(["remote", "hybrid", "onsite"]).default("remote"),
    prompt: z.string().max(4000).default(""),
    postedWithin: postedWithin.default("7d"),
    modeId: id.optional(),
    sourceIds: z.array(id).max(120).optional(),
    jobUrl: z.string().trim().max(2000).optional().default(""),
  }),
  "discovery.keep": z.object({
    jobs: z.array(discoveryPosting).min(1).max(DISCOVER_STUDIO_BATCH_LIMIT),
  }),
  "studio.batch.start": z.object({
    requestId: z.uuid(),
    libraryResumeId: id,
    jobs: z.array(discoveryPosting).min(1).max(DISCOVER_STUDIO_BATCH_LIMIT),
    regenerate: z.boolean().default(false),
  }),
  "studio.batch.status": z.object({ batchId: id.optional() }),
  "studio.batch.retry": z.object({
    itemId: id,
    description: z.string().trim().min(80).max(50000).optional(),
    regenerate: z.boolean().default(false),
  }),
  "studio.draft.open": z.object({ draftId: id }),
  "discovery.save": z.object({
    title: z.string().trim().min(1).max(200).default("Fullstack Engineer"),
    workplace: z.enum(["remote", "hybrid", "onsite"]).default("remote"),
    prompt: z.string().max(4000).default(""),
    postedWithin: postedWithin.default("7d"),
    masterResume: z
      .object({
        url: optionalUrl,
        name: z.string().max(200),
        uploadedAt: z.string().max(50),
      })
      .nullable()
      .optional(),
  }),
  "application.update": z.object({
    id,
    stage: z.enum(stages as [string, ...string[]]),
    resumeId: id.nullable(),
    followUp: z.union([z.literal(""), z.iso.date()]).optional(),
    contactEmail: z.union([z.literal(""), z.email()]).optional(),
    emailDraft: z
      .object({
        subject: z.string().min(1).max(300),
        body: z.string().min(1).max(20000),
        coverLetter: z.string().min(1).max(50000),
      })
      .optional(),
  }),
  "application.reapply": z.object({ id }),
  "application.compose": z.object({
    jobIds: z.array(id).min(1).max(20),
    modeId: id,
  }),
  "application.send": z.object({
    id,
    resumeId: id.optional(),
  }),
  "resume.batch": z.object({ jobIds: z.array(id).min(1).max(20), modeId: id }),
  "resume.generate": z.object({ jobId: id, modeId: id }),
  "resume.ready": z.object({ id }),
  "jobs.refit": z.object({
    limit: z.number().int().min(1).max(40).optional().default(20),
  }),
  "portfolio.save": portfolioSchema,
  "portfolio.publish": z.object({}),
  "portfolio.unpublish": z.object({}),
  "portfolio.contact-settings": z.object({
    email: z.union([z.literal(""), z.email()]),
  }),
  "settings.save": z.object({
    dailyTarget: z.number().int().min(1).max(DISCOVER_STUDIO_BATCH_LIMIT),
    scanTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    scanEnabled: z.boolean(),
    aiBudget: z.number().min(0).max(1000),
    discoveryDefaultTitle: short.optional(),
    discoveryDefaultWorkplace: z.enum(["remote", "hybrid", "onsite"]).optional(),
    discoveryTitle: z.string().max(200).optional(),
    discoveryWorkplace: z.enum(["remote", "hybrid", "onsite"]).optional(),
    discoveryPrompt: z.string().max(4000).optional(),
    discoveryPostedWithin: postedWithin.optional(),
    geminiModel: geminiModel.optional(),
    aiProvider: aiProvider.optional(),
    aiModel: z.string().min(1).max(100).optional(),
    masterResume: z
      .object({
        url: optionalUrl,
        name: z.string().max(200),
        uploadedAt: z.string().max(50),
      })
      .nullable()
      .optional(),
    autoApplyMode: z.enum(["off", "assist", "autonomous"]).optional(),
    autoApplyMinScore: z.number().int().min(0).max(100).optional(),
    autoApplyDailyCap: z
      .number()
      .int()
      .min(1)
      .max(DISCOVER_STUDIO_BATCH_LIMIT)
      .optional(),
    autoApplyCountDate: z.string().max(20).optional(),
    autoApplyCountToday: z.number().int().min(0).max(100).optional(),
  }),
  "autoApply.buildQueue": z.object({
    modeId: z.string().trim().min(1).max(80).optional(),
    limit: z.number().int().min(1).max(DISCOVER_STUDIO_BATCH_LIMIT).optional(),
  }),
  "ai.credentials.save": z
    .object({
      apiKey: z.string().trim().min(10).max(500),
      provider: aiProvider.optional(),
      model: z.string().min(1).max(100).optional(),
    })
    .superRefine((d, ctx) => {
      const provider = (d.provider || "gemini") as AiProvider;
      if (!isAiProvider(provider)) {
        ctx.addIssue({
          code: "custom",
          message: "Unsupported AI provider",
          path: ["provider"],
        });
        return;
      }
      if (d.model && !isAllowedAiModel(provider, d.model)) {
        ctx.addIssue({
          code: "custom",
          message: `Model not allowed for ${provider}`,
          path: ["model"],
        });
      }
    }),
  "ai.credentials.clear": z.object({}),
  "source.add": z
    .object({
      company: z.string().trim().max(200).default(""),
      provider: z.preprocess(
        (v) => (v === "" || v == null ? undefined : v),
        z.enum(["greenhouse", "lever", "ashby", "linkedin", "indeed", "jobright"]).optional(),
      ),
      board: z.string().trim().max(500).default(""),
      url: z.string().trim().max(2000).default(""),
    })
    .superRefine((d, ctx) => {
      if (d.url.trim() || d.board.trim()) return;
      ctx.addIssue({
        code: "custom",
        message: "Paste a careers/job URL, or provide a board slug.",
        path: ["url"],
      });
    }),
  "source.resolve": z.object({
    url: z.string().trim().min(3).max(2000),
    title: z.string().trim().max(200).default(""),
  }),
  "source.suggest": z.object({
    count: z.number().int().min(1).max(20).default(10),
    title: z.string().trim().max(200).default(""),
    prompt: z.string().trim().max(2000).default(""),
  }),
  "source.toggle": z.object({ id }),
  "recruiter.save": z.object({
    id: id.optional(),
    name: short,
    email: z.email(),
    company: short,
    notes: optional,
    followUp: z.union([z.literal(""), z.iso.date()]).default(""),
  }),
  "recruiter.delete": z.object({ id }),
  "linkedin.import": z.object({}),
  "linkedin.disconnect": z.object({}),
  "gmail.sync": z.object({}),
  "gmail.disconnect": z.object({}),
  "gmail.link": z.object({ id, jobId: id.nullable() }),
  scan: z.object({}),
  "resumeLibrary.create": z.object({
    name: short,
    sourceUrl: optionalUrl.default(""),
    plainText: z.string().trim().min(40).max(200000),
    makeDefault: z.boolean().optional().default(false),
  }),
  "resumeLibrary.setDefault": z.object({ id }),
  "resumeLibrary.delete": z.object({ id }),
  "studio.jd.scrape": z.object({
    url: z.string().url().max(2000),
  }),
  "studio.enrich": z.object({
    libraryResumeId: id,
    jdUrl: z.union([z.literal(""), z.string().url().max(2000)]).default(""),
    jdText: z.string().trim().max(50000).default(""),
    boldTerms: z.array(z.string().trim().min(1).max(80)).max(40).default([]),
    notes: z.string().max(2000).default(""),
  }),
  "studio.publish": z.object({ draftId: id }),
  "studio.deleteDraft": z.object({ draftId: id }),
  "studio.updateDraft": z.object({
    draftId: id,
    plainText: z.string().trim().min(40).max(200000),
  }),
  "studio.editChat": z.object({
    draftId: id,
    message: z.string().trim().min(2).max(4000),
  }),
  "extension.markApplied": z.object({
    applicationId: id.optional(),
    jobId: id.optional(),
    draftId: id.optional(),
    url: z.string().trim().max(2000).optional(),
    note: z.string().trim().max(500).optional(),
    autonomous: z.boolean().optional(),
  }),
  "extension.saveAnswers": z.object({
    answers: z
      .array(
        z.object({
          key: z.string().trim().min(1).max(120),
          label: z.string().trim().min(1).max(200),
          value: z.string().trim().min(1).max(2000),
          kind: z.enum(["text", "yesno", "select"]).default("text"),
          updatedAt: z.string().max(40).optional(),
        }),
      )
      .min(1)
      .max(40),
    company: z.string().trim().max(200).optional(),
  }),
};

const resumeRun = z.object({
  text: z.string().max(5000),
  bold: z.boolean().optional(),
});
export const structuredResumeSchema = z.object({
  title: z.string().max(200).optional(),
  sections: z
    .array(
      z.object({
        id: z.string().max(200),
        heading: z.string().max(200),
        lines: z.array(z.array(resumeRun)).max(400),
      }),
    )
    .max(40),
});

function mapLibraryItem(row: {
  id: string;
  name: string;
  sourceUrl: string;
  plainText: string;
  structuredJson: unknown;
  isDefault: boolean;
  createdAt: Date;
  updatedAt: Date;
}) {
  const parsed = structuredResumeSchema.safeParse(row.structuredJson);
  const structured = (parsed.success
    ? parsed.data
    : structuredFromPlainText(row.plainText || row.name)) as StructuredResume;
  return {
    id: row.id,
    name: row.name,
    sourceUrl: row.sourceUrl,
    plainText: row.plainText,
    structured,
    isDefault: row.isDefault,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mapStudioDraft(row: {
  id: string;
  jobId: string | null;
  libraryResumeId: string | null;
  name: string;
  jdUrl: string;
  jdText: string;
  boldTerms: unknown;
  plainText: string;
  structuredJson: unknown;
  shareToken: string | null;
  publishedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}) {
  const parsed = structuredResumeSchema.safeParse(row.structuredJson);
  const structured = (parsed.success
    ? parsed.data
    : structuredFromPlainText(row.plainText || row.name)) as StructuredResume;
  const boldTerms = Array.isArray(row.boldTerms)
    ? row.boldTerms.map(String)
    : [];
  return {
    id: row.id,
    jobId: row.jobId,
    libraryResumeId: row.libraryResumeId,
    name: row.name,
    jdUrl: row.jdUrl,
    jdText: row.jdText,
    boldTerms,
    plainText: row.plainText,
    structured,
    shareToken: row.shareToken,
    publishedAt: row.publishedAt?.toISOString() || null,
    shareUrl: row.shareToken
      ? `${apiOrigin}/api/public/studio/${row.shareToken}`
      : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
@Injectable()
export class AppService {
  async owner() {
    let owner = await db.owner.findUnique({ where: { id: "owner" } });
    if (!owner) {
      const s = emptyState();
      owner = await db.owner.create({
        data: {
          id: "owner",
          profile: json(s.profile),
          modes: json(s.modes),
          settings: json(s.settings),
          portfolioDraft: json(s.portfolio),
        },
      });
    }
    return owner;
  }
  async extractPlainFromSourceUrl(sourceUrl: string, nameHint = "resume.pdf") {
    const assetId = assetIdFromUrl(sourceUrl);
    if (!assetId) return "";
    try {
      const local = await localAsset(assetId);
      if (!local?.buffer?.length) return "";
      const original =
        local.asset.originalName ||
        nameHint ||
        (local.asset.mime === "application/pdf"
          ? "resume.pdf"
          : local.asset.mime?.includes("word")
            ? "resume.docx"
            : "resume.txt");
      return (await extractCvFromBuffer(original, local.buffer)).trim();
    } catch {
      return "";
    }
  }

  async ensureResumeLibrary(settings: Settings, portfolio?: Portfolio) {
    const count = await db.resumeLibraryItem.count();
    if (count > 0) {
      await this.repairPlaceholderLibraryItems(portfolio);
      return;
    }
    const master = settings.masterResume;
    if (!master?.url && !master?.name) return;

    let plain = "";
    if (master.url) {
      plain = await this.extractPlainFromSourceUrl(
        master.url,
        master.name || "resume.pdf",
      );
    }
    if (!plain && portfolio) {
      const fromPortfolio = masterCvText(portfolioDefaults(portfolio)).trim();
      if (fromPortfolio.length >= 80) plain = fromPortfolio;
    }
    if (!plain || isPlaceholderResumeText(plain)) {
      // Do not seed a fake enrichable resume — Studio must upload real text.
      return;
    }
    const structured = structuredFromPlainText(plain);
    await db.resumeLibraryItem.create({
      data: {
        name: master.name || "Master Resume",
        sourceUrl: master.url || "",
        plainText: plain,
        structuredJson: json(structured),
        isDefault: true,
      },
    });
  }

  async repairPlaceholderLibraryItems(portfolio?: Portfolio) {
    const items = await db.resumeLibraryItem.findMany({ take: 50 });
    for (const item of items) {
      if (!isPlaceholderResumeText(item.plainText)) continue;
      let plain = "";
      if (item.sourceUrl) {
        plain = await this.extractPlainFromSourceUrl(
          item.sourceUrl,
          item.name || "resume.pdf",
        );
      }
      if (!plain && portfolio) {
        const fromPortfolio = masterCvText(portfolioDefaults(portfolio)).trim();
        if (fromPortfolio.length >= 80) plain = fromPortfolio;
      }
      if (!plain || isPlaceholderResumeText(plain)) continue;
      await db.resumeLibraryItem.update({
        where: { id: item.id },
        data: {
          plainText: plain,
          structuredJson: json(structuredFromPlainText(plain)),
        },
      });
    }
  }

  async hydrateLibraryResume(libraryId: string, portfolio?: Portfolio) {
    const library = await db.resumeLibraryItem.findUnique({
      where: { id: libraryId },
    });
    if (!library) return null;
    if (!isPlaceholderResumeText(library.plainText)) return library;

    let plain = "";
    if (library.sourceUrl) {
      plain = await this.extractPlainFromSourceUrl(
        library.sourceUrl,
        library.name || "resume.pdf",
      );
    }
    if (!plain && portfolio) {
      const fromPortfolio = masterCvText(portfolioDefaults(portfolio)).trim();
      if (fromPortfolio.length >= 80) plain = fromPortfolio;
    }
    if (!plain || isPlaceholderResumeText(plain)) return library;

    return db.resumeLibraryItem.update({
      where: { id: library.id },
      data: {
        plainText: plain,
        structuredJson: json(structuredFromPlainText(plain)),
      },
    });
  }

  async state(): Promise<AppState> {
    const owner = await this.owner();
    const settings = owner.settings as unknown as Settings;
    await this.ensureResumeLibrary(
      settings,
      owner.portfolioDraft as unknown as Portfolio,
    );
    const [
      jobs,
      apps,
      resumes,
      sources,
      tasks,
      recruiters,
      inquiries,
      threads,
      gmail,
      resumeLibrary,
      studioDrafts,
    ] = await Promise.all([
      db.job.findMany({ orderBy: { discoveredAt: "desc" }, take: 5000 }),
      db.application.findMany({
        include: {
          events: { orderBy: { at: "asc" } },
          job: { select: {
            studioDrafts: { orderBy: { createdAt: "desc" }, take: 1, select: { id: true } },
          } },
        },
      }),
      db.resume.findMany({ orderBy: { createdAt: "desc" } }),
      db.source.findMany(),
      db.task.findMany({ orderBy: { createdAt: "desc" }, take: 30 }),
      db.recruiter.findMany(),
      db.inquiry.findMany({ orderBy: { createdAt: "desc" }, take: 200 }),
      db.mailThread.findMany({ orderBy: { date: "desc" }, take: 100 }),
      db.integration.findUnique({
        where: { provider: "gmail" },
        select: { provider: true },
      }),
      db.resumeLibraryItem.findMany({ orderBy: { updatedAt: "desc" } }),
      db.studioDraft.findMany({ orderBy: { updatedAt: "desc" }, take: 50 }),
    ]);
    const defaultLib = resumeLibrary.find((r) => r.isDefault) || resumeLibrary[0];
    const syncedSettings: Settings = {
      ...settings,
      masterResume: defaultLib
        ? {
            url: defaultLib.sourceUrl || settings.masterResume?.url || "",
            name: defaultLib.name,
            uploadedAt:
              settings.masterResume?.uploadedAt ||
              defaultLib.updatedAt.toISOString(),
          }
        : settings.masterResume || null,
    };
    return {
      profile: owner.profile as unknown as Profile,
      modes: owner.modes as unknown as CareerMode[],
      settings: syncedSettings,
      portfolio: owner.portfolioDraft as unknown as Portfolio,
      contactRecipient:
        owner.contactRecipient ||
        process.env.CONTACT_NOTIFY_EMAIL ||
        process.env.OWNER_EMAIL ||
        "",
      emailDeliveryConfigured: !!(
        (process.env.RESEND_API_KEY && process.env.CONTACT_FROM_EMAIL) ||
        (process.env.SMTP_HOST && process.env.CONTACT_FROM_EMAIL)
      ),
      jobs: jobs.map((j) => ({
        ...(j.payload as unknown as Job),
        id: j.id,
        active: j.active,
        viewed: j.viewed,
        hidden: j.hidden,
        discoveredAt: j.discoveredAt.toISOString(),
      })),
      applications: JSON.parse(JSON.stringify(
        apps.map(({ job, ...application }) => ({
          ...application,
          studioDraftId: job.studioDrafts[0]?.id ?? null,
        })),
      )),
      resumes: JSON.parse(JSON.stringify(resumes)),
      resumeLibrary: resumeLibrary.map(mapLibraryItem),
      studioDrafts: studioDrafts.map(mapStudioDraft),
      sources: JSON.parse(JSON.stringify(sources)),
      tasks: JSON.parse(JSON.stringify(tasks)),
      recruiters,
      inquiries: JSON.parse(JSON.stringify(inquiries)),
      threads: JSON.parse(JSON.stringify(threads)),
      gmailConnected: !!gmail,
      linkedinConnected: !!(await db.integration.findUnique({
        where: { provider: "linkedin" },
        select: { provider: true },
      })),
      aiConfigured: await ownerAiConfigured(),
    };
  }
  async task(type: string, data: unknown = {}) {
    const task = await db.$transaction(async (tx) => {
      const lock = BigInt(
        type === "scan"
          ? 1001
          : type === "gmail"
            ? 1002
            : type === "resume"
              ? 1003
              : type === "compose"
                ? 1005
                : type === "send"
                  ? 1006
                  : 1004,
      );
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${lock})`;
      const limit =
        type === "resume" || type === "compose"
          ? 20
          : type === "notify"
            ? 200
            : type === "send"
              ? 20
              : 1;
      if (
        (await tx.task.count({
          where: { type, status: { in: ["queued", "running"] } },
        })) >= limit
      )
        throw new BadRequestException(
          type === "resume" || type === "compose"
            ? "Up to 20 generation tasks can be queued at a time."
            : type === "send"
              ? "Up to 20 send tasks can be queued at a time."
              : "This task is already queued or running.",
        );
      return tx.task.create({ data: { type } });
    });
    try {
      await queue.add(
        type,
        { taskId: task.id, ...(data as object) },
        { jobId: task.id },
      );
    } catch {
      await db.task.update({
        where: { id: task.id },
        data: {
          status: "failed",
          message: "Queue unavailable. Check Redis and retry.",
        },
      });
      throw new BadRequestException(
        "Queue unavailable. Start Redis and the worker.",
      );
    }
    return { taskId: task.id };
  }
  async action(action: string, raw: unknown) {
    const schema = schemas[action];
    if (!schema) throw new NotFoundException("Unknown action");
    const parsed = schema.safeParse(raw);
    if (!parsed.success)
      throw new BadRequestException(
        parsed.error.issues
          .map((i) => `${i.path.join(".")}: ${i.message}`)
          .join("; "),
      );
    const d = parsed.data as any;
    const o = await this.owner();
    switch (action) {
      case "profile.save": {
        await db.owner.update({
          where: { id: o.id },
          data: { profile: json(d) },
        });
        await this.rematch(d, o.modes as unknown as CareerMode[]);
        break;
      }
      case "mode.save": {
        const modes = o.modes as unknown as CareerMode[];
        if (!modes.some((m) => m.id === d.id))
          throw new BadRequestException("Unknown career mode");
        const updated = modes.map((m) => (m.id === d.id ? d : m));
        await db.owner.update({
          where: { id: o.id },
          data: { modes: json(updated) },
        });
        await this.rematch(o.profile as unknown as Profile, updated);
        break;
      }
      case "job.save": {
        const job = await db.job.findUnique({ where: { id: d.id } });
        if (!job) throw new NotFoundException("Job not found");
        const payload = job.payload as unknown as Job;
        await db.application.upsert({
          where: { jobId: d.id },
          update: {},
          create: {
            jobId: d.id,
            contactEmail: payload.contactEmail || null,
            sendStatus: "none",
            events: { create: { type: "saved", note: "Job saved" } },
          },
        });
        break;
      }
      case "job.hide": {
        const j = await db.job.findUniqueOrThrow({ where: { id: d.id } });
        await db.job.update({
          where: { id: j.id },
          data: { hidden: !j.hidden },
        });
        break;
      }
      case "job.view": {
        await db.job.update({ where: { id: d.id }, data: { viewed: true } });
        const a = await db.application.findUnique({ where: { jobId: d.id } });
        if (a)
          await db.applicationEvent.create({
            data: {
              applicationId: a.id,
              type: "opened",
              note: "Opened employer application page. Submission not confirmed.",
            },
          });
        break;
      }
      case "job.apply": {
        const job = await db.job.findUnique({ where: { id: d.id } });
        if (!job) throw new NotFoundException("Job not found");
        const payload = job.payload as unknown as Job;
        const ready = await db.resume.findFirst({
          where: { jobId: d.id, ready: true },
          orderBy: { createdAt: "desc" },
        });
        const now = new Date();
        await db.job.update({ where: { id: d.id }, data: { viewed: true } });
        const existing = await db.application.findUnique({
          where: { jobId: d.id },
        });
        if (existing) {
          await db.application.update({
            where: { id: existing.id },
            data: {
              stage: "Applied",
              appliedAt: existing.appliedAt || now,
              resumeId: ready?.id || existing.resumeId,
              events: {
                create: {
                  type: "applied",
                  note: "Applied via Discover (employer application link).",
                },
              },
            },
          });
        } else {
          await db.application.create({
            data: {
              jobId: d.id,
              stage: "Applied",
              appliedAt: now,
              resumeId: ready?.id || null,
              contactEmail: payload.contactEmail || null,
              sendStatus: "none",
              events: {
                create: {
                  type: "applied",
                  note: "Applied via Discover (employer application link).",
                },
              },
            },
          });
        }
        break;
      }
      case "job.import": {
        const url = canonicalUrl(d.url);
        if (await db.job.findUnique({ where: { url } }))
          throw new BadRequestException(
            "This job URL is already in your workspace.",
          );
        const now = new Date().toISOString();
        const payload = matchAll(
          {
            id: "",
            company: d.company,
            title: d.title,
            location: d.location || "Not specified",
            url,
            remote: false,
            workplaceType: "onsite",
            countries: [],
            worldwide: false,
            salary: "Not disclosed",
            salaryMin: null,
            employment: "Not specified",
            technologies: [],
            description: d.description,
            source: "Manual",
            sourceId: crypto.randomUUID(),
            postedAt: now,
            discoveredAt: now,
            active: true,
            viewed: false,
            hidden: false,
            matches: {},
          },
          o.profile as unknown as Profile,
          o.modes as unknown as CareerMode[],
        );
        const created = await db.job.create({
          data: {
            company: d.company,
            title: d.title,
            location: payload.location,
            url,
            fingerprint: fingerprint(payload),
            payload: json(payload),
          },
        });
        await db.application.create({
          data: {
            jobId: created.id,
            stage: "Saved",
            events: {
              create: {
                type: "saved",
                note: "Saved from a manual job import",
              },
            },
          },
        });
        break;
      }
      case "application.log": {
        const url = canonicalUrl(d.url);
        const appliedAt = d.appliedAt ? new Date(d.appliedAt) : new Date();
        if (Number.isNaN(appliedAt.getTime()))
          throw new BadRequestException("Enter the date and time you applied.");
        let job = await db.job.findUnique({ where: { url } });
        if (!job) {
          const now = new Date().toISOString();
          const payload = matchAll(
            {
              id: "",
              company: d.company,
              title: d.title,
              location: d.location || "Not specified",
              url,
              remote: false,
              workplaceType: "onsite",
              countries: [],
              worldwide: false,
              salary: "Not disclosed",
              salaryMin: null,
              employment: "Not specified",
              technologies: [],
              description: `${d.title} at ${d.company}. Logged from a manual application.`,
              source: "Manual",
              sourceId: crypto.randomUUID(),
              postedAt: now,
              discoveredAt: now,
              active: true,
              viewed: true,
              hidden: false,
              matches: {},
            },
            o.profile as unknown as Profile,
            o.modes as unknown as CareerMode[],
          );
          job = await db.job.create({
            data: {
              company: d.company,
              title: d.title,
              location: payload.location,
              url,
              fingerprint: fingerprint(payload),
              payload: json(payload),
              viewed: true,
            },
          });
        }
        const existing = await db.application.findUnique({
          where: { jobId: job.id },
        });
        if (existing?.appliedAt && existing.stage === "Applied") break;
        if (existing) {
          await db.application.update({
            where: { id: existing.id },
            data: {
              stage: "Applied",
              appliedAt: existing.appliedAt || appliedAt,
              events: {
                create: {
                  type: "applied",
                  note: "Logged from a manual application",
                },
              },
            },
          });
        } else {
          await db.application.create({
            data: {
              jobId: job.id,
              stage: "Applied",
              appliedAt,
              events: {
                create: {
                  type: "applied",
                  note: "Logged from a manual application",
                },
              },
            },
          });
        }
        break;
      }
      case "extension.saveAnswers": {
        const profile = o.profile as unknown as Profile;
        const now = new Date().toISOString();
        const incoming: AnswerMemoryItem[] = [];
        for (const row of d.answers || []) {
          const label = String(row.label || "").trim();
          const value = String(row.value || "").trim();
          if (!label || !value || /^select\b/i.test(value)) continue;
          const key =
            answerMemoryKey(label, d.company || "") ||
            String(row.key || "").trim();
          if (!key) continue;
          incoming.push({
            key,
            label: label.slice(0, 200),
            value: value.slice(0, 2000),
            kind:
              row.kind === "yesno" || row.kind === "select"
                ? row.kind
                : /^(yes|no)$/i.test(value)
                  ? "yesno"
                  : "text",
            updatedAt: row.updatedAt || now,
          });
        }
        if (!incoming.length) return { ok: true, saved: 0, answerMemory: profile.answerMemory || [] };
        const answerMemory = mergeAnswerMemory(profile.answerMemory, incoming);
        const nextProfile: Profile = { ...profile, answerMemory };
        const visa = answerMemory.find((item) => item.key === "visa_sponsorship");
        if (visa) {
          const v = visa.value.toLowerCase();
          if (v === "yes" || v.startsWith("yes")) nextProfile.needsSponsorship = true;
          if (v === "no" || v.startsWith("no")) nextProfile.needsSponsorship = false;
        }
        const residence = answerMemory.find(
          (item) => item.key === "country_of_residence" || item.key === "phone_country",
        );
        if (residence?.value && !/^\+?\d/.test(residence.value)) {
          nextProfile.country = residence.value;
        }
        await db.owner.update({
          where: { id: o.id },
          data: { profile: json(nextProfile) },
        });
        return {
          ok: true,
          saved: incoming.length,
          answerMemory,
        };
      }
      case "extension.markApplied": {
        let app = d.applicationId
          ? await db.application.findUnique({ where: { id: d.applicationId } })
          : null;
        if (!app && d.jobId) {
          app = await db.application.findUnique({ where: { jobId: d.jobId } });
        }
        if (!app && d.url?.trim()) {
          const matched = await findSavedJobForApplyUrl(d.url.trim());
          if (matched?.application) app = matched.application;
          else if (matched) {
            app = await db.application.create({
              data: {
                jobId: matched.id,
                stage: "Saved",
                events: {
                  create: {
                    type: "status",
                    note: "Created from Chrome apply extension",
                  },
                },
              },
            });
          }
        }
        if (!app && d.jobId) {
          app = await db.application.create({
            data: {
              jobId: d.jobId,
              stage: "Saved",
              events: {
                create: {
                  type: "status",
                  note: "Created from Chrome apply extension",
                },
              },
            },
          });
        }
        if (!app)
          throw new BadRequestException(
            "Save this job in JobNester before marking it Applied.",
          );
        const draftNote = d.draftId ? ` · Studio draft ${d.draftId}` : "";
        const note =
          d.note?.trim() ||
          `Marked Applied via Chrome extension${draftNote}`;
        const appliedAt = app.appliedAt || new Date();
        const alreadyApplied = app.stage === "Applied" && !!app.appliedAt;
        const updated = alreadyApplied
          ? app
          : await db.application.update({
              where: { id: app.id },
              data: {
                stage: "Applied",
                appliedAt,
                events: {
                  create: {
                    type: "status",
                    note,
                  },
                },
              },
            });
        const markedJob = await db.job.findUnique({ where: { id: updated.jobId } });
        if (markedJob) {
          const siblings = await findJobsByCompanyTitle(
            markedJob.company,
            markedJob.title,
            markedJob.location,
          );
          for (const sibling of siblings) {
            if (!sibling.application || sibling.application.id === updated.id)
              continue;
            if (
              sibling.application.stage === "Applied" &&
              sibling.application.appliedAt
            )
              continue;
            await db.application.update({
              where: { id: sibling.application.id },
              data: {
                stage: "Applied",
                appliedAt: sibling.application.appliedAt || appliedAt,
                events: {
                  create: {
                    type: "status",
                    note: `${note} · matched ${markedJob.company} listing`,
                  },
                },
              },
            });
          }
        }
        if (d.autonomous && !alreadyApplied) {
          const settings = o.settings as unknown as Settings;
          const today = new Date().toISOString().slice(0, 10);
          const sameDay = settings.autoApplyCountDate === today;
          const nextSettings: Settings = {
            ...settings,
            autoApplyCountDate: today,
            autoApplyCountToday: (sameDay ? settings.autoApplyCountToday || 0 : 0) + 1,
          };
          await db.owner.update({
            where: { id: o.id },
            data: { settings: json(nextSettings) },
          });
        }
        return {
          applicationId: updated.id,
          jobId: updated.jobId,
          stage: "Applied",
          alreadyApplied,
        };
      }
      case "autoApply.buildQueue": {
        const settings = o.settings as unknown as Settings;
        const mode =
          (settings.autoApplyMode as string) || "off";
        if (mode === "off") {
          return {
            ok: false,
            error:
              "Turn on AI apply in Settings (Assist or Autonomous) before starting a queue.",
            queue: [],
          };
        }
        const today = new Date().toISOString().slice(0, 10);
        const used =
          settings.autoApplyCountDate === today
            ? settings.autoApplyCountToday || 0
            : 0;
        const cap = Math.min(
          DISCOVER_STUDIO_BATCH_LIMIT,
          Math.max(1, settings.autoApplyDailyCap || settings.dailyTarget || 10),
        );
        const remaining = Math.max(0, cap - used);
        if (!remaining) {
          return {
            ok: false,
            error: `Daily AI apply cap reached (${cap}). Raise the cap in Settings or try tomorrow.`,
            queue: [],
            used,
            cap,
          };
        }
        const modeId =
          d.modeId ||
          (o.modes as unknown as CareerMode[])?.[0]?.id ||
          "fullstack";
        const minScore = Math.max(0, Math.min(100, settings.autoApplyMinScore ?? 70));
        const limit = Math.min(remaining, d.limit || cap);
        const jobs = await db.job.findMany({
          where: { active: true, hidden: false },
          include: {
            application: true,
            studioDrafts: { orderBy: { updatedAt: "desc" }, take: 1 },
          },
        });
        const profile = o.profile as unknown as Profile;
        const modes = o.modes as unknown as CareerMode[];
        const ranked = jobs
          .map((row) => {
            const payload = row.payload as unknown as Job;
            const app = row.application;
            const draftId = row.studioDrafts[0]?.id || null;
            if (!app || app.stage !== "Saved" || app.appliedAt) return null;
            if (!draftId) return null;
            const matched = matchAll(payload, profile, modes);
            const m = matched[modeId] || Object.values(matched)[0];
            const score = m?.cvFit?.score ?? m?.score ?? 0;
            if (score < minScore) return null;
            return {
              url: payload.url || row.url,
              draftId,
              jobId: row.id,
              title: payload.title || row.title,
              company: payload.company || row.company,
              score,
            };
          })
          .filter(Boolean)
          .sort((a, b) => (b!.score || 0) - (a!.score || 0))
          .slice(0, limit)
          .map(({ score: _s, ...item }) => item);
        return {
          ok: true,
          mode,
          queue: ranked,
          used,
          cap,
          remaining: remaining - ranked.length,
          minScore,
        };
      }
      case "application.update": {
        const a = await db.application.findUniqueOrThrow({
          where: { id: d.id },
        });
        if (d.resumeId) {
          const r = await db.resume.findUnique({ where: { id: d.resumeId } });
          if (!r || !r.ready || r.jobId !== a.jobId)
            throw new BadRequestException(
              "Select a reviewed CV belonging to this job.",
            );
        }
        if (d.stage === "Applied" && !d.resumeId)
          throw new BadRequestException(
            "Select the CV actually submitted before marking Applied.",
          );
        if (
          a.appliedAt &&
          a.resumeId &&
          d.resumeId &&
          a.resumeId !== d.resumeId
        )
          throw new BadRequestException(
            "The submitted CV is immutable. Record a deliberate reapplication instead of replacing history.",
          );
        await db.application.update({
          where: { id: a.id },
          data: {
            stage: d.stage,
            resumeId: d.resumeId || a.resumeId,
            appliedAt:
              d.stage === "Applied" ? a.appliedAt || new Date() : a.appliedAt,
            followUp: d.followUp ? new Date(d.followUp) : null,
            ...(d.contactEmail !== undefined
              ? { contactEmail: d.contactEmail || null }
              : {}),
            ...(d.emailDraft
              ? {
                  emailDraft: json(d.emailDraft),
                  sendStatus:
                    a.sendStatus === "sent" ? a.sendStatus : "drafted",
                }
              : {}),
            events: {
              create: {
                type: "status",
                note: `Moved to ${d.stage}${d.stage === "Applied" ? ` • CV: ${d.resumeId}` : ""}`,
              },
            },
          },
        });
        break;
      }
      case "application.compose": {
        if (!(o.profile as unknown as Profile).confirmed)
          throw new BadRequestException("Confirm your experience first.");
        if (
          !(o.modes as unknown as CareerMode[]).some((m) => m.id === d.modeId)
        )
          throw new BadRequestException("Unknown mode");
        const ids = [...new Set(d.jobIds)] as string[];
        if ((await db.job.count({ where: { id: { in: ids } } })) !== ids.length)
          throw new BadRequestException("One or more jobs no longer exist.");
        const tasks = [];
        for (const jobId of ids) {
          await db.application.upsert({
            where: { jobId },
            update: { sendStatus: "none" },
            create: { jobId, stage: "Saved", sendStatus: "none" },
          });
          const queued = await this.task("compose", { jobId, modeId: d.modeId });
          await db.application.update({
            where: { jobId },
            data: { composeTaskId: queued.taskId },
          });
          tasks.push(queued);
        }
        return { tasks };
      }
      case "application.send": {
        const a = await db.application.findUniqueOrThrow({
          where: { id: d.id },
        });
        const draft = a.emailDraft as {
          subject?: string;
          body?: string;
          coverLetter?: string;
        } | null;
        if (!draft?.subject || !draft?.body || !draft?.coverLetter)
          throw new BadRequestException(
            "Compose and review the application email before sending.",
          );
        if (!a.contactEmail)
          throw new BadRequestException(
            "Add a recipient email, or open the job link when no company email is available.",
          );
        if (
          !(await db.integration.findUnique({ where: { provider: "gmail" } }))
        )
          throw new BadRequestException(
            "Connect Gmail in Settings to send applications.",
          );
        const resumeId = d.resumeId || a.resumeId;
        if (!resumeId)
          throw new BadRequestException(
            "Select a reviewed CV to attach before sending.",
          );
        const resume = await db.resume.findUnique({ where: { id: resumeId } });
        if (!resume || !resume.ready || resume.jobId !== a.jobId)
          throw new BadRequestException(
            "Select a reviewed CV belonging to this job.",
          );
        await db.application.update({
          where: { id: a.id },
          data: { resumeId, sendStatus: "sending" },
        });
        return this.task("send", { applicationId: a.id, resumeId });
      }
      case "application.reapply": {
        const a = await db.application.findUniqueOrThrow({
          where: { id: d.id },
        });
        if (!a.appliedAt)
          throw new BadRequestException(
            "This application has no previous submission.",
          );
        await db.application.update({
          where: { id: a.id },
          data: {
            stage: "Saved",
            resumeId: null,
            appliedAt: null,
            followUp: null,
            events: {
              create: {
                type: "reapplication",
                note: `Deliberate reapplication started. Previous submission: ${a.appliedAt.toISOString()}; submitted CV: ${a.resumeId || "not recorded"}.`,
              },
            },
          },
        });
        break;
      }
      case "resume.batch": {
        if (!(o.profile as unknown as Profile).confirmed)
          throw new BadRequestException("Confirm your experience first.");
        if (
          !(o.modes as unknown as CareerMode[]).some((m) => m.id === d.modeId)
        )
          throw new BadRequestException("Unknown mode");
        const ids = [...new Set(d.jobIds)] as string[];
        if ((await db.job.count({ where: { id: { in: ids } } })) !== ids.length)
          throw new BadRequestException("One or more jobs no longer exist.");
        const tasks = [];
        for (const jobId of ids)
          tasks.push(await this.task("resume", { jobId, modeId: d.modeId }));
        return { tasks };
      }
      case "resume.generate": {
        if (!(o.profile as unknown as Profile).confirmed)
          throw new BadRequestException(
            "Confirm your professional experience first.",
          );
        if (!(await db.job.findUnique({ where: { id: d.jobId } })))
          throw new NotFoundException("Job not found");
        if (
          !(o.modes as unknown as CareerMode[]).some((m) => m.id === d.modeId)
        )
          throw new BadRequestException("Unknown mode");
        return this.task("resume", d);
      }
      case "resume.ready": {
        await db.resume.update({ where: { id: d.id }, data: { ready: true } });
        break;
      }
      case "portfolio.save": {
        const draft = portfolioSchema.parse(portfolioDefaults(d));
        if (
          draft.publicResumeId &&
          !(await db.resume.findFirst({
            where: { id: draft.publicResumeId, ready: true },
          }))
        )
          throw new BadRequestException("Public CV must be reviewed.");
        const profile = syncProfileFromPortfolio(
          o.profile as unknown as Profile,
          draft,
        );
        await db.owner.update({
          where: { id: o.id },
          data: {
            portfolioDraft: json(draft),
            profile: json(profile),
          },
        });
        await this.rematch(profile, o.modes as unknown as CareerMode[]);
        void this.refreshCvFit(15).catch(() => undefined);
        break;
      }
      case "jobs.refit": {
        await this.refreshCvFit(d.limit ?? 20);
        break;
      }
      case "portfolio.contact-settings": {
        await db.owner.update({
          where: { id: o.id },
          data: { contactRecipient: d.email || null },
        });
        break;
      }
      case "portfolio.unpublish": {
        await db.owner.update({
          where: { id: o.id },
          data: {
            portfolioPublished: Prisma.DbNull,
            portfolioDraft: json({
              ...(o.portfolioDraft as object),
              published: false,
            }),
          },
        });
        break;
      }
      case "portfolio.publish": {
        const p = portfolioSchema.parse(
          portfolioDefaults(o.portfolioDraft as unknown as Portfolio),
        );
        const profile = syncProfileFromPortfolio(
          o.profile as unknown as Profile,
          p,
        );
        await db.owner.update({
          where: { id: o.id },
          data: {
            portfolioPublished: json({ ...p, published: true }),
            portfolioDraft: json({ ...p, published: true }),
            profile: json(profile),
          },
        });
        await this.rematch(profile, o.modes as unknown as CareerMode[]);
        break;
      }
      case "settings.save": {
        const prev = o.settings as unknown as Settings;
        const provider = (d.aiProvider ||
          prev.aiProvider ||
          "gemini") as AiProvider;
        const model =
          d.aiModel ||
          d.geminiModel ||
          prev.aiModel ||
          prev.geminiModel ||
          defaultModelForProvider(
            isAiProvider(provider) ? provider : "gemini",
          );
        if (d.aiModel && isAiProvider(provider) && !isAllowedAiModel(provider, d.aiModel))
          throw new BadRequestException(
            `Model ${d.aiModel} is not allowed for ${provider}`,
          );
        const settings = {
          ...prev,
          ...d,
          dailyTarget: clampDailyTarget(d.dailyTarget ?? prev.dailyTarget),
          autoApplyDailyCap: clampDailyTarget(
            d.autoApplyDailyCap ??
              prev.autoApplyDailyCap ??
              d.dailyTarget ??
              prev.dailyTarget,
          ),
          autoApplyMinScore: Math.max(
            0,
            Math.min(
              100,
              Number(
                d.autoApplyMinScore ?? prev.autoApplyMinScore ?? 70,
              ) || 70,
            ),
          ),
          autoApplyMode:
            d.autoApplyMode === "assist" || d.autoApplyMode === "autonomous"
              ? d.autoApplyMode
              : d.autoApplyMode === "off"
                ? "off"
                : prev.autoApplyMode || "off",
          aiProvider: isAiProvider(provider) ? provider : "gemini",
          aiModel: model,
          geminiModel:
            (isAiProvider(provider) ? provider : "gemini") === "gemini"
              ? model
              : prev.geminiModel,
        };
        await db.owner.update({
          where: { id: o.id },
          data: { settings: json(settings) },
        });
        break;
      }
      case "ai.credentials.save": {
        const prev = o.settings as unknown as Settings;
        const provider = (d.provider ||
          prev.aiProvider ||
          "gemini") as AiProvider;
        const model =
          d.model ||
          prev.aiModel ||
          defaultModelForProvider(provider);
        await db.integration.upsert({
          where: { provider: "llm" },
          update: {
            encryptedTokens: seal({ apiKey: d.apiKey, provider }),
          },
          create: {
            provider: "llm",
            encryptedTokens: seal({ apiKey: d.apiKey, provider }),
          },
        });
        // Drop legacy gemini-only credential row after migrating.
        await db.integration.deleteMany({ where: { provider: "gemini" } });
        const settings = {
          ...prev,
          aiProvider: provider,
          aiModel: model,
          ...(provider === "gemini" ? { geminiModel: model } : {}),
        };
        await db.owner.update({
          where: { id: o.id },
          data: { settings: json(settings) },
        });
        break;
      }
      case "ai.credentials.clear": {
        await db.integration.deleteMany({
          where: { provider: { in: ["llm", "gemini"] } },
        });
        break;
      }
      case "source.resolve": {
        return this.resolveSourceUrl(
          d.url,
          d.title ||
            (o.settings as unknown as Settings).discoveryTitle ||
            "",
        );
      }
      case "source.add": {
        const resolved = await this.resolveSourceSpecs({
          url: d.url || "",
          board: d.board || "",
          provider: d.provider,
          company: d.company || "",
          title:
            (o.settings as unknown as Settings).discoveryTitle || "",
        });
        if (!resolved.sources.length) {
          return {
            ok: false,
            added: [],
            count: 0,
            sources: [],
            note:
              resolved.note ||
              "Could not turn that into a crawlable source. Try Jobright, LinkedIn, Indeed, or a Greenhouse, Lever, or Ashby board URL.",
            method: resolved.method || "error",
          };
        }
        const added = await upsertBoardSpecs(resolved.sources, true);
        const keys = new Set(
          resolved.sources.map(
            (s) => `${s.provider}:${s.board}`.toLowerCase(),
          ),
        );
        const saved = (await db.source.findMany()).filter((s) =>
          keys.has(`${s.provider}:${s.board}`.toLowerCase()),
        );
        return {
          ok: true,
          added,
          count: added.length || saved.length,
          note: resolved.note,
          method: resolved.method,
          sources: saved.map((s) => ({
            id: s.id,
            company: s.company,
            provider: s.provider,
            board: s.board,
            enabled: s.enabled,
          })),
        };
      }
      case "source.suggest": {
        const existing = await db.source.findMany({
          select: { provider: true, board: true },
        });
        let specs: BoardSpec[] = [];
        let method = "curated";
        try {
          const suggested = await aiRequest(
            "/v1/jobs/suggest-sources",
            {
              count: d.count || 10,
              title:
                d.title ||
                (o.settings as unknown as Settings).discoveryTitle ||
                "",
              prompt:
                d.prompt ||
                (o.settings as unknown as Settings).discoveryPrompt ||
                "",
              exclude: existing,
              useAi: true,
            },
            z.object({
              sources: z.array(
                z.object({
                  company: z.string(),
                  provider: z.enum(["greenhouse", "lever", "ashby"]),
                  board: z.string(),
                  url: z.string().optional(),
                }),
              ),
              method: z.string().optional(),
            }),
          );
          specs = (suggested.sources || []).map((s) => ({
            company: s.company,
            provider: s.provider,
            board: s.board,
          }));
          method = suggested.method || "ai";
        } catch {
          specs = boardsNotIn(CURATED_BOARDS, existing, d.count || 10);
          method = "curated-fallback";
        }
        if (!specs.length) {
          specs = boardsNotIn(CURATED_BOARDS, existing, d.count || 10);
          method = "curated-fallback";
        }
        const added = await upsertBoardSpecs(specs, true);
        return {
          ok: true,
          added,
          count: added.length,
          method,
        };
      }
      case "source.toggle": {
        const source = await db.source.findUniqueOrThrow({
          where: { id: d.id },
        });
        await db.source.update({
          where: { id: d.id },
          data: { enabled: !source.enabled },
        });
        break;
      }
      case "recruiter.save": {
        const { id, ...data } = d;
        if (id) await db.recruiter.update({ where: { id }, data });
        else await db.recruiter.create({ data });
        break;
      }
      case "recruiter.delete": {
        await db.recruiter.delete({ where: { id: d.id } });
        break;
      }
      case "linkedin.disconnect": {
        await db.integration.deleteMany({ where: { provider: "linkedin" } });
        break;
      }
      case "linkedin.import": {
        const integration = await db.integration.findUnique({
          where: { provider: "linkedin" },
        });
        if (!integration)
          throw new BadRequestException("Connect LinkedIn first.");
        const { identity } = unseal<any>(integration.encryptedTokens);
        await db.owner.update({
          where: { id: o.id },
          data: {
            profile: json({
              ...(o.profile as object),
              ...(identity.name
                ? { name: String(identity.name).slice(0, 200) }
                : {}),
              ...(identity.email ? { contactEmail: identity.email } : {}),
            }),
          },
        });
        break;
      }
      case "gmail.sync": {
        if (
          !(await db.integration.findUnique({ where: { provider: "gmail" } }))
        )
          throw new BadRequestException("Connect Gmail first.");
        return this.task("gmail");
      }
      case "gmail.disconnect": {
        await db.integration.deleteMany({ where: { provider: "gmail" } });
        await db.mailThread.deleteMany();
        break;
      }
      case "gmail.link": {
        if (
          d.jobId &&
          !(await db.application.findUnique({ where: { jobId: d.jobId } }))
        )
          throw new BadRequestException("Choose an existing application.");
        await db.mailThread.update({
          where: { id: d.id },
          data: { jobId: d.jobId },
        });
        break;
      }
      case "resumeLibrary.create": {
        if (isPlaceholderResumeText(d.plainText)) {
          throw new BadRequestException(
            "That file doesn’t contain a readable resume. Upload your original PDF/DOCX/TXT, not a previous tailored export.",
          );
        }
        const structured = structuredFromPlainText(d.plainText);
        const makeDefault =
          !!d.makeDefault || (await db.resumeLibraryItem.count()) === 0;
        if (makeDefault)
          await db.resumeLibraryItem.updateMany({ data: { isDefault: false } });
        const created = await db.resumeLibraryItem.create({
          data: {
            name: d.name,
            sourceUrl: d.sourceUrl || "",
            plainText: d.plainText,
            structuredJson: json(structured),
            isDefault: makeDefault,
          },
        });
        if (makeDefault) {
          const settings = {
            ...(o.settings as unknown as Settings),
            masterResume: {
              url: created.sourceUrl,
              name: created.name,
              uploadedAt: created.createdAt.toISOString(),
            },
          };
          await db.owner.update({
            where: { id: o.id },
            data: { settings: json(settings) },
          });
        }
        return { item: mapLibraryItem(created) };
      }
      case "resumeLibrary.setDefault": {
        const item = await db.resumeLibraryItem.findUnique({
          where: { id: d.id },
        });
        if (!item) throw new NotFoundException("Resume not found");
        await db.resumeLibraryItem.updateMany({ data: { isDefault: false } });
        const updated = await db.resumeLibraryItem.update({
          where: { id: d.id },
          data: { isDefault: true },
        });
        const settings = {
          ...(o.settings as unknown as Settings),
          masterResume: {
            url: updated.sourceUrl,
            name: updated.name,
            uploadedAt: updated.updatedAt.toISOString(),
          },
        };
        await db.owner.update({
          where: { id: o.id },
          data: { settings: json(settings) },
        });
        return { item: mapLibraryItem(updated) };
      }
      case "resumeLibrary.delete": {
        const item = await db.resumeLibraryItem.findUnique({
          where: { id: d.id },
        });
        if (!item) throw new NotFoundException("Resume not found");
        await db.resumeLibraryItem.delete({ where: { id: d.id } });
        if (item.isDefault) {
          const next = await db.resumeLibraryItem.findFirst({
            orderBy: { updatedAt: "desc" },
          });
          if (next) {
            await db.resumeLibraryItem.update({
              where: { id: next.id },
              data: { isDefault: true },
            });
            await db.owner.update({
              where: { id: o.id },
              data: {
                settings: json({
                  ...(o.settings as unknown as Settings),
                  masterResume: {
                    url: next.sourceUrl,
                    name: next.name,
                    uploadedAt: next.updatedAt.toISOString(),
                  },
                }),
              },
            });
          } else {
            await db.owner.update({
              where: { id: o.id },
              data: {
                settings: json({
                  ...(o.settings as unknown as Settings),
                  masterResume: null,
                }),
              },
            });
          }
        }
        break;
      }
      case "studio.jd.scrape": {
        return scrapeJobDescription(d.url);
      }
      case "studio.enrich": {
        let library = await this.hydrateLibraryResume(
          d.libraryResumeId,
          o.portfolioDraft as unknown as Portfolio,
        );
        if (!library)
          throw new NotFoundException("Select a library resume first.");
        if (isPlaceholderResumeText(library.plainText)) {
          throw new BadRequestException(
            "This resume has no readable text yet. Re-upload the PDF/DOCX/TXT in Resume Studio, then generate again.",
          );
        }
        let jdText: string = (d.jdText || "").trim();
        let jdUrl = d.jdUrl || "";
        if (!jdText && jdUrl) {
          const scraped = await scrapeJobDescription(jdUrl);
          jdText = scraped.description;
          jdUrl = scraped.url;
        }
        if (
          jdText.length < 80 ||
          (/linkedin\.com/i.test(jdUrl) && looksLikeLinkedInTeaser(jdText))
        )
          throw new BadRequestException(
            "Paste the full job description text (LinkedIn links often only return a short teaser).",
          );
        const sourceStructured = mapLibraryItem(library).structured;
        let enriched: StructuredResume = sourceStructured;
        let method = "structure-preserved";
        let changed: string[] = [];
        const atsKeywords = extractAtsKeywords(jdText);
        let emphasis = Array.from(
          new Map(
            [...(d.boldTerms || []), ...atsKeywords]
              .map((t) => t.trim())
              .filter(Boolean)
              .map((t) => [t.toLowerCase(), t] as const),
          ).values(),
        ).slice(0, 40);
        try {
          const result = await aiRequest(
            "/v1/resumes/enrich",
            {
              resume: sourceStructured,
              jdText,
              boldTerms: emphasis,
              notes: d.notes || "",
              useAi: true,
            },
            z.object({
              title: z.string().optional(),
              sections: z.array(z.any()),
              changed: z.array(z.string()).optional(),
              method: z.string().optional(),
              boldTerms: z.array(z.string()).optional(),
              atsKeywords: z.array(z.string()).optional(),
            }),
          );
          const parsed = structuredResumeSchema.safeParse(result);
          if (Array.isArray(result.boldTerms) && result.boldTerms.length) {
            emphasis = Array.from(
              new Map(
                [...emphasis, ...result.boldTerms]
                  .map((t) => String(t).trim())
                  .filter(Boolean)
                  .map((t) => [t.toLowerCase(), t] as const),
              ).values(),
            ).slice(0, 40);
          }
          if (parsed.success) {
            enriched = applyBoldTerms(
              parsed.data as StructuredResume,
              emphasis,
            );
            method = result.method || "ai-enriched";
            changed = result.changed || [];
          } else {
            enriched = applyBoldTerms(sourceStructured, emphasis);
          }
        } catch {
          enriched = applyBoldTerms(sourceStructured, emphasis);
          method = "structure-preserved";
          changed = emphasis.length
            ? [`Emphasized ATS keywords: ${emphasis.slice(0, 8).join(", ")}`]
            : [];
        }
        // Score against curated JD keywords only (not noisy Title-Case chrome).
        const atsKeywordsClean = extractAtsKeywords(jdText);
        emphasis = Array.from(
          new Map(
            [...emphasis, ...atsKeywordsClean]
              .map((t) => String(t).trim())
              .filter(Boolean)
              .map((t) => [t.toLowerCase(), t] as const),
          ).values(),
        ).slice(0, 40);

        let plainText = plainTextFromStructured(enriched);
        let atsFit = scoreAtsFit(plainText, jdText, atsKeywordsClean);
        // Weave remaining high-signal JD keywords into Skills so coverage
        // reflects attached terms (target ≥90% keyword match).
        if (atsFit.score < 90 && atsFit.missing.length) {
          enriched = applyBoldTerms(
            weaveAtsKeywords(enriched, atsFit.missing),
            emphasis,
          );
          plainText = plainTextFromStructured(enriched);
          atsFit = scoreAtsFit(plainText, jdText, atsKeywordsClean);
          changed = [
            ...changed,
            `Attached ${Math.min(atsFit.matched.length, atsFit.keywords.length)} ATS keywords for JD coverage`,
          ];
          method =
            method === "structure-preserved"
              ? "keyword-weaved"
              : `${method}+keyword-weaved`;
        }
        // Align header + recent experience titles to the JD role (same as batch).
        const jdTitle =
          emphasis.find((t) =>
            /\b(engineer|developer|architect|manager|designer|scientist|analyst)\b/i.test(
              t,
            ),
          ) ||
          jdText
            .split(/\n/)
            .map((l) => l.trim())
            .find(
              (l) =>
                l.length > 3 &&
                l.length < 120 &&
                /\b(engineer|developer|architect|manager|designer|scientist|analyst)\b/i.test(
                  l,
                ) &&
                !/responsibilities|requirements|qualifications/i.test(l),
            ) ||
          "";
        if (jdTitle) {
          const tailored = tailorStudioResumeForJob(
            enriched,
            { title: jdTitle, description: jdText },
            enriched,
          );
          enriched = tailored.structured;
          plainText = tailored.plainText;
          atsFit = tailored.atsFit;
          emphasis = Array.from(
            new Map(
              [...emphasis, ...tailored.boldTerms]
                .map((t) => String(t).trim())
                .filter(Boolean)
                .map((t) => [t.toLowerCase(), t] as const),
            ).values(),
          ).slice(0, 40);
          changed = [...changed, `Aligned title to ${jdTitle}`];
          method = `${method}+title-aligned`;
        }
        const covered = ensureAtsCoverage(
          enriched,
          jdText,
          atsKeywordsClean,
        );
        if (covered.changed) {
          enriched = covered.structured;
          plainText = covered.plainText;
          atsFit = covered.atsFit;
          changed = [
            ...changed,
            `Revamped ATS coverage to ${atsFit.score}%`,
          ];
        }
        const jobId = await findJobIdForResume({ jdUrl });
        const draft = await db.studioDraft.create({
          data: {
            libraryResumeId: library.id,
            jobId: jobId || null,
            name: `${library.name} · tailored`,
            jdUrl,
            jdText,
            boldTerms: json(emphasis),
            plainText,
            structuredJson: json(enriched),
          },
        });
        await refitDraftResume(draft, plainText).catch(() => undefined);
        return {
          draft: mapStudioDraft(draft),
          method,
          changed,
          atsFit,
        };
      }
      case "studio.publish": {
        const draft = await db.studioDraft.findUnique({
          where: { id: d.draftId },
        });
        if (!draft) throw new NotFoundException("Draft not found");
        const token =
          draft.shareToken || randomBytes(18).toString("base64url");
        const published = await db.studioDraft.update({
          where: { id: draft.id },
          data: {
            shareToken: token,
            publishedAt: draft.publishedAt || new Date(),
          },
        });
        return { draft: mapStudioDraft(published) };
      }
      case "studio.deleteDraft": {
        await db.studioDraft.deleteMany({ where: { id: d.draftId } });
        break;
      }
      case "studio.updateDraft": {
        const draft = await db.studioDraft.findUnique({
          where: { id: d.draftId },
        });
        if (!draft) throw new NotFoundException("Draft not found");
        const structured = structuredFromPlainText(d.plainText);
        const boldTerms = Array.isArray(draft.boldTerms)
          ? draft.boldTerms.map(String)
          : [];
        const withBold = applyBoldTerms(structured, boldTerms);
        const plainText = plainTextFromStructured(withBold);
        const updated = await db.studioDraft.update({
          where: { id: draft.id },
          data: {
            plainText,
            structuredJson: json(withBold),
          },
        });
        const mapped = mapStudioDraft(updated);
        const atsFit = scoreAtsFit(
          mapped.plainText,
          draft.jdText || "",
          boldTerms,
        );
        await refitDraftResume(updated, mapped.plainText).catch(() => undefined);
        return { draft: mapped, atsFit };
      }
      case "studio.editChat": {
        const draft = await db.studioDraft.findUnique({
          where: { id: d.draftId },
        });
        if (!draft) throw new NotFoundException("Draft not found");
        const source = mapStudioDraft(draft).structured;
        const boldTerms = Array.isArray(draft.boldTerms)
          ? draft.boldTerms.map(String)
          : [];
        let edited = source;
        let reply = "Updated the resume.";
        let method = "structure-preserved";
        try {
          const result = await aiRequest(
            "/v1/resumes/edit-chat",
            {
              resume: source,
              message: d.message,
              jdText: draft.jdText || "",
              useAi: true,
            },
            z.object({
              title: z.string().optional(),
              sections: z.array(z.any()),
              reply: z.string().optional(),
              method: z.string().optional(),
            }),
          );
          const parsed = structuredResumeSchema.safeParse(result);
          if (parsed.success) {
            edited = applyBoldTerms(
              parsed.data as StructuredResume,
              boldTerms,
            );
            reply = String(result.reply || reply);
            method = result.method || "ai-edited";
          }
        } catch {
          reply =
            "Could not apply an AI edit right now. Try again or switch to Manual edit.";
          method = "error";
        }
        let plainText = plainTextFromStructured(edited);
        let atsFit = scoreAtsFit(plainText, draft.jdText || "", boldTerms);
        const wantsAts =
          /ats|keyword|regenerate this tailored|strengthen ats/i.test(
            d.message || "",
          );
        if (wantsAts && draft.jdText) {
          const covered = ensureAtsCoverage(
            edited,
            draft.jdText,
            boldTerms,
          );
          if (covered.changed) {
            edited = covered.structured;
            plainText = covered.plainText;
            atsFit = covered.atsFit;
            reply = `${reply} ATS coverage is now ${atsFit.score}%.`;
            method = `${method}+keyword-weaved`;
          } else {
            atsFit = covered.atsFit;
          }
        }
        const updated = await db.studioDraft.update({
          where: { id: draft.id },
          data: {
            plainText,
            structuredJson: json(edited),
          },
        });
        const mapped = mapStudioDraft(updated);
        atsFit = scoreAtsFit(
          mapped.plainText,
          draft.jdText || "",
          boldTerms,
        );
        await refitDraftResume(updated, mapped.plainText).catch(() => undefined);
        return { draft: mapped, reply, method, atsFit };
      }
      case "scan": {
        if (!(o.profile as unknown as Profile).country)
          throw new BadRequestException(
            "Set your work country before scanning.",
          );
        if (!(await db.source.count({ where: { enabled: true } })))
          throw new BadRequestException(
            "Add an enabled employer source in Settings.",
          );
        return this.task("scan");
      }
      case "discovery.save": {
        const settings = {
          ...(o.settings as unknown as Settings),
          discoveryTitle: d.title,
          discoveryWorkplace: d.workplace as WorkplaceType,
          discoveryPrompt: d.prompt || "",
          discoveryPostedWithin: (d.postedWithin || "7d") as PostedWithin,
          ...(d.masterResume !== undefined
            ? { masterResume: d.masterResume }
            : {}),
        };
        await db.owner.update({
          where: { id: o.id },
          data: { settings: json(settings) },
        });
        break;
      }
      case "discovery.crawl": {
        const settings = o.settings as unknown as Settings;
        let intent = {
          title: d.title as string,
          workplace: d.workplace as WorkplaceType,
          keywords: [] as string[],
        };
        if ((d.prompt || "").trim()) {
          try {
            intent = await aiRequest(
              "/v1/jobs/search-intent",
              {
                prompt: d.prompt,
                title: d.title,
                workplace: d.workplace,
                useAi: true,
              },
              z.object({
                title: z.string(),
                workplace: z.enum(["remote", "hybrid", "onsite"]),
                keywords: z.array(z.string()).default([]),
              }),
            );
          } catch {
            /* keep defaults */
          }
        }
        const title = intent.title || d.title;
        const workplace = (intent.workplace || d.workplace) as WorkplaceType;
        await db.owner.update({
          where: { id: o.id },
          data: {
            settings: json({
              ...settings,
              discoveryTitle: title,
              discoveryWorkplace: workplace,
              discoveryPrompt: d.prompt || "",
              discoveryPostedWithin: (d.postedWithin || "7d") as PostedWithin,
            }),
          },
        });
        const seededSources =
          d.sourceIds !== undefined ? 0 : await ensureStarterSources();
        const { sources, expanded } = await sourcesForDiscoveryCrawl({
          title,
          prompt: d.prompt || "",
          expandWithAi: false,
          extraLimit: 16,
          sourceIds: d.sourceIds,
        });
        if (!sources.length) {
          throw new BadRequestException(
            d.sourceIds !== undefined
              ? d.sourceIds.length === 0
                ? "Select at least one employer source before searching."
                : "None of the selected sources were found. Refresh and try again."
              : "No employer sources available. Add boards in Discover or Settings.",
          );
        }
        const existingJobs = await db.job.findMany({
          select: {
            url: true,
            company: true,
            title: true,
            fingerprint: true,
            payload: true,
            application: {
              select: { id: true, stage: true, appliedAt: true },
            },
          },
          take: 5000,
        });
        const existingUrls = new Set(existingJobs.map((j) => j.url));
        const existingFingerprints = new Set(
          existingJobs.map((j) => j.fingerprint).filter(Boolean),
        );
        const existingSourceKeys = new Set(
          existingJobs.map((j) => {
            const p = j.payload as unknown as Job;
            return `${p.source}:${p.sourceId}`;
          }),
        );
        const appliedRows = existingJobs.filter(
          (j) => j.application?.stage === "Applied",
        );
        const appliedUrls = new Set(appliedRows.map((j) => j.url));
        const appliedFingerprints = new Set(
          appliedRows.map((j) => j.fingerprint).filter(Boolean),
        );
        const appliedJobs = appliedRows.map((j) => ({
          company: j.company,
          title: j.title,
          url: j.url,
        }));
        const profile = o.profile as unknown as Profile;
        const modes = o.modes as unknown as CareerMode[];
        const batchLimit = clampDailyTarget(settings.dailyTarget);
        const result = await crawlBoards({
          sources,
          profile,
          modes,
          title,
          workplace,
          prompt: d.prompt || "",
          keywords: intent.keywords || [],
          postedWithin: (d.postedWithin || "7d") as PostedWithin,
          modeId: d.modeId || modes[0]?.id || "fullstack",
          existingUrls,
          existingSourceKeys,
          existingFingerprints,
          appliedUrls,
          appliedFingerprints,
          appliedJobs,
          resultLimit: batchLimit,
          jobUrl:
            d.jobUrl ||
            extractCareerUrls(d.prompt || "").find(Boolean) ||
            "",
          resolveBoard: async (url) => {
            const resolved = await resolveCareerBoard(url);
            const source = resolved?.sources[0];
            return source
              ? { provider: source.provider, board: source.board }
              : parseBoardUrl(url);
          },
        });
        const savedJobs = await db.job.findMany({
          where: { url: { in: result.jobs.map((job) => canonicalUrl(job.url)) } },
          select: {
            id: true,
            url: true,
            fingerprint: true,
            application: {
              select: { id: true, stage: true, appliedAt: true },
            },
            studioDrafts: {
              orderBy: { createdAt: "desc" },
              take: 1,
              select: { id: true },
            },
          },
        });
        const jobsByUrl = new Map(savedJobs.map((job) => [job.url, job]));
        const jobsByFingerprint = new Map(
          savedJobs.map((job) => [job.fingerprint, job]),
        );
        const jobs = result.jobs
          .map((job) => {
            const saved =
              jobsByUrl.get(canonicalUrl(job.url)) ||
              jobsByFingerprint.get(fingerprint(job));
            const stage =
              saved?.application?.stage ||
              job.stage ||
              (saved?.application ? "Saved" : null);
            return {
              ...job,
              id: saved?.id || job.id,
              alreadySaved: !!saved?.application || !!job.alreadySaved,
              stage,
              appliedAt:
                saved?.application?.appliedAt?.toISOString?.() ||
                saved?.application?.appliedAt ||
                job.appliedAt ||
                null,
              studioDraftId: saved?.studioDrafts[0]?.id,
            };
          })
          .filter((job) => job.stage !== "Applied");
        await db.auditLog.create({
          data: {
            action: "discovery.crawl",
            metadata: json({
              title,
              workplace,
              crawled: result.crawled,
              cleaned: result.cleaned,
              siteTotal: result.siteTotal,
              skippedApplied: result.skippedApplied,
              returned: result.jobs.length,
              seededSources,
              expandedSources: expanded.length,
              sourceErrors: result.sourceErrors,
            }),
          },
        });
        return {
          ok: true,
          title,
          workplace,
          crawled: result.crawled,
          cleaned: result.cleaned,
          siteTotal: result.siteTotal,
          skippedApplied: result.skippedApplied,
          sourceStats: result.sourceStats,
          jobs,
          sourceErrors: result.sourceErrors,
          seededSources,
          expandedSources: expanded,
        };
      }
      case "discovery.keep": {
        const profile = o.profile as unknown as Profile;
        const modes = o.modes as unknown as CareerMode[];
        return db.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(12012)`;
          const savedIds: string[] = [];
          const skipped: string[] = [];
          for (const row of d.jobs) {
            const job = await upsertDiscoveryJob(tx, row, profile, modes);
            if (await tx.application.findUnique({ where: { jobId: job.id } })) {
              skipped.push(row.url);
              continue;
            }
            await tx.application.create({
              data: {
                jobId: job.id,
                stage: "Saved",
                contactEmail: row.contactEmail || null,
                events: { create: { type: "saved", note: "Saved from Discover crawl" } },
              },
            });
            savedIds.push(job.id);
          }
          await tx.auditLog.create({
            data: {
              action: "discovery.keep",
              metadata: json({ saved: savedIds.length, skipped: skipped.length }),
            },
          });
          return { ok: true, savedIds, skipped };
        }, { timeout: 20000 });
      }
      case "studio.batch.start": {
        const existing = await getStudioBatch(d.requestId);
        if (existing) return { batch: existing };
        const settings = o.settings as unknown as Settings;
        const batchLimit = clampDailyTarget(settings.dailyTarget);
        if (d.jobs.length > batchLimit) {
          throw new BadRequestException(
            `Generate at most ${batchLimit} resumes at a time (Settings → Max jobs per batch).`,
          );
        }
        // Require each posting to already be saved into Applications.
        const urls = d.jobs.map((j: { url: string }) => canonicalUrl(j.url));
        const saved = await db.job.findMany({
          where: { url: { in: urls } },
          select: {
            url: true,
            application: { select: { id: true } },
          },
        });
        const savedUrls = new Set(
          saved.filter((j) => j.application).map((j) => j.url),
        );
        const unsaved = urls.filter((u: string) => !savedUrls.has(u));
        if (unsaved.length) {
          throw new BadRequestException(
            "Save selected jobs to Applications first, then generate resumes.",
          );
        }
        const library = await this.hydrateLibraryResume(
          d.libraryResumeId,
          o.portfolioDraft as unknown as Portfolio,
        );
        if (!library || isPlaceholderResumeText(library.plainText))
          throw new BadRequestException("Choose a Resume Studio library resume with readable text.");
        return { batch: await startStudioBatch({
          ...d,
          jobs: d.jobs.slice(0, batchLimit),
          source: mapLibraryItem(library).structured,
          profile: o.profile as unknown as Profile,
          modes: o.modes as unknown as CareerMode[],
        }) };
      }
      case "studio.batch.status":
        return { batch: await getStudioBatch(d.batchId) };
      case "studio.batch.retry":
        return { batch: await retryStudioBatchItem(d.itemId, d.description, d.regenerate) };
      case "studio.draft.open": {
        const draft = await db.studioDraft.findUnique({ where: { id: d.draftId } });
        if (!draft) throw new NotFoundException("Resume draft not found.");
        const versions = draft.jobId
          ? await db.studioDraft.findMany({
              where: { jobId: draft.jobId },
              orderBy: { createdAt: "desc" },
              select: { id: true, createdAt: true },
            })
          : [];
        const mapped = mapStudioDraft(draft);
        return {
          draft: mapped,
          versions,
          atsFit: scoreAtsFit(mapped.plainText, mapped.jdText, mapped.boldTerms),
        };
      }
      case "discovery.search": {
        // Back-compat: crawl preview is preferred; keep rank-after-scan for older clients.
        const draft = portfolioDefaults(
          (o.portfolioDraft || {}) as unknown as Portfolio,
        );
        const settings = o.settings as unknown as Settings;
        const hasResume =
          !!settings.masterResume?.url ||
          !!draft.resume?.url ||
          masterCvText(draft).trim().length >= 40;
        if (!hasResume)
          throw new BadRequestException(
            "Upload your Master Resume before searching for jobs.",
          );
        let intent = {
          title: d.title as string,
          workplace: d.workplace as WorkplaceType,
          keywords: [] as string[],
        };
        if ((d.prompt || "").trim()) {
          try {
            intent = await aiRequest(
              "/v1/jobs/search-intent",
              {
                prompt: d.prompt,
                title: d.title,
                workplace: d.workplace,
                useAi: true,
              },
              z.object({
                title: z.string(),
                workplace: z.enum(["remote", "hybrid", "onsite"]),
                keywords: z.array(z.string()).default([]),
              }),
            );
          } catch {
            /* keep defaults */
          }
        }
        const title = intent.title || d.title;
        const workplace = (intent.workplace || d.workplace) as WorkplaceType;
        const nextSettings: Settings = {
          ...settings,
          dailyTarget: clampDailyTarget(settings.dailyTarget),
          discoveryTitle: title,
          discoveryWorkplace: workplace,
          discoveryPrompt: d.prompt || "",
          discoveryPostedWithin: (d.postedWithin || "7d") as PostedWithin,
        };
        await db.owner.update({
          where: { id: o.id },
          data: { settings: json(nextSettings) },
        });

        const profile = o.profile as unknown as Profile;
        const seededSources = await ensureStarterSources();
        // Expand beyond current enabled list so search is not stuck on starters.
        await sourcesForDiscoveryCrawl({
          title,
          prompt: d.prompt || "",
          expandWithAi: false,
          extraLimit: 12,
        });
        let taskId: string | undefined;
        let scanning = false;
        let scanSkippedReason: string | undefined;
        const enabledSources = await db.source.count({
          where: { enabled: true },
        });
        if (!enabledSources) {
          scanSkippedReason =
            "Add an enabled employer source in Settings, or Generate 10 with AI.";
        } else {
          try {
            const task = await this.task("scan");
            taskId = (task as { taskId?: string }).taskId;
            scanning = !!taskId;
          } catch {
            const running = await db.task.findFirst({
              where: { type: "scan", status: { in: ["queued", "running"] } },
              orderBy: { createdAt: "desc" },
            });
            if (running) {
              taskId = running.id;
              scanning = true;
            }
          }
        }
        await db.auditLog.create({
          data: {
            action: "discovery.search",
            metadata: json({
              title,
              workplace,
              taskId: taskId || null,
              keywords: intent.keywords || [],
              seededSources,
              scanSkippedReason: scanSkippedReason || null,
            }),
          },
        });
        return {
          ok: true,
          pending: scanning,
          taskId,
          title,
          workplace,
          jobIds: scanning ? [] : undefined,
          seededSources,
          scanSkippedReason,
          jobCount: await db.job.count({
            where: { active: true, hidden: false },
          }),
        };
      }
      case "discovery.rank": {
        const draft = portfolioDefaults(
          (o.portfolioDraft || {}) as unknown as Portfolio,
        );
        const settings = o.settings as unknown as Settings;
        const hasResume =
          !!settings.masterResume?.url ||
          !!draft.resume?.url ||
          masterCvText(draft).trim().length >= 40;
        if (!hasResume)
          throw new BadRequestException(
            "Upload your Master Resume before ranking jobs.",
          );
        const profile = o.profile as unknown as Profile;
        const modes = o.modes as unknown as CareerMode[];
        await this.rematch(profile, modes);
        await this.refreshCvFit(40);
        const apps = await db.application.findMany({
          where: { appliedAt: { not: null } },
          select: { jobId: true },
        });
        const applied = new Set(apps.map((a) => a.jobId));
        const jobs = await db.job.findMany({
          where: { active: true, hidden: false },
        });
        const ranked = rankDiscoverJobs(
          jobs.map((j) => ({
            ...(j.payload as unknown as Job),
            id: j.id,
            active: j.active,
            viewed: j.viewed,
            hidden: j.hidden,
            discoveredAt: j.discoveredAt.toISOString(),
          })),
          {
            modeId: d.modeId || modes[0]?.id || "fullstack",
            workplace: d.workplace as WorkplaceType,
            title: d.title,
            postedWithin: (d.postedWithin ||
              settings.discoveryPostedWithin ||
              "7d") as PostedWithin,
            appliedJobIds: applied,
            limit: 10,
          },
        );
        const jobCount = await db.job.count({
          where: { active: true, hidden: false },
        });
        const emptyReason =
          ranked.length > 0
            ? undefined
            : jobCount === 0
              ? "No jobs in your workspace yet. Set your work country in Profile, then Search again so starter boards can scan — or add sources in Settings."
              : "No unapplied jobs matched this title, workplace, and posted window. Widen Posted to Any time or switch workplace.";
        return {
          ok: true,
          jobIds: ranked.map((j) => j.id),
          title: d.title,
          workplace: d.workplace,
          postedWithin: d.postedWithin || settings.discoveryPostedWithin || "7d",
          jobCount,
          emptyReason,
        };
      }
    }
    await db.auditLog.create({
      data: { action, metadata: json({ recordId: d.id || null }) },
    });
    return { ok: true };
  }
  async resolveSourceUrl(url: string, title = "") {
    const local = parseBoardUrl(url);
    if (local) {
      return {
        sources: [local],
        note: `Detected ${local.provider} board “${local.board}”.`,
        method: "parsed" as const,
      };
    }
    const search = parseSearchSource(url);
    if (search) {
      return {
        sources: [search],
        note: `Added ${search.company}. Search uses your Discover title and fetches matching jobs.`,
        method: "parsed" as const,
      };
    }
    const career = await resolveCareerBoard(url);
    if (career?.sources.length) {
      return {
        sources: career.sources,
        note: career.note,
        method: career.method,
      };
    }
    let aggregatorHost = "";
    try {
      aggregatorHost = new URL(
        /^https?:\/\//i.test(url) ? url : `https://${url}`,
      ).hostname.replace(/^www\./, "");
    } catch {
      aggregatorHost = "";
    }
    if (
      aggregatorHost &&
      isAggregatorHost(aggregatorHost) &&
      !isSearchableAggregatorHost(aggregatorHost)
    ) {
      const brand = humanizeBoard(aggregatorHost.split(".")[0] || "that site");
      return {
        sources: [] as BoardSpec[],
        note:
          `Recognized ${brand} from the URL — JobNester can’t crawl ${brand} job feeds. ` +
          "Paste LinkedIn, Indeed, Jobright, or the company’s Greenhouse, Lever, or Ashby apply link instead.",
        method: "unsupported",
      };
    }
    try {
      const resolved = await aiRequest(
        "/v1/jobs/resolve-source",
        { url, title, useAi: true },
        z.object({
          sources: z.array(
            z.object({
              company: z.string(),
              provider: z.enum(["greenhouse", "lever", "ashby"]),
              board: z.string(),
            }),
          ),
          note: z.string().optional(),
          method: z.string().optional(),
        }),
      );
      const sources = uniqueBoards(
        (resolved.sources || []).map((s) => ({
          company: s.company,
          provider: s.provider,
          board: s.board,
        })),
      ).filter((s) => /^[a-zA-Z0-9_-]{1,100}$/.test(s.board));
      if (sources.length) {
        return {
          sources,
          note:
            resolved.note ||
            "Mapped that URL to crawlable employer boards.",
          method: (resolved.method || "mapped") as string,
        };
      }
    } catch {
      /* fall through */
    }
    try {
      const host = aggregatorHost || new URL(
        /^https?:\/\//i.test(url) ? url : `https://${url}`,
      ).hostname.replace(/^www\./, "");
      const guess = host.split(".")[0].replace(/[^a-zA-Z0-9_-]/g, "");
      if (guess) {
        return {
          sources: [
            {
              company: humanizeBoard(guess),
              provider: "greenhouse" as const,
              board: guess,
            },
          ],
          note: `Guessed Greenhouse board “${guess}” from the site. Toggle it off if scans fail.`,
          method: "suggested",
        };
      }
    } catch {
      /* ignore */
    }
    return {
      sources: [] as BoardSpec[],
      note: "Could not resolve that URL into a crawlable source.",
      method: "error",
    };
  }

  async resolveSourceSpecs(input: {
    url: string;
    board: string;
    provider?: "greenhouse" | "lever" | "ashby" | "linkedin" | "indeed" | "jobright";
    company: string;
    title?: string;
  }) {
    const url = (input.url || "").trim();
    const boardField = (input.board || "").trim();
    if (url || /:\/\//.test(boardField) || boardField.includes("/")) {
      const target = url || boardField;
      const resolved = await this.resolveSourceUrl(target, input.title || "");
      if (resolved.sources.length) {
        if (input.company.trim() && resolved.sources.length === 1) {
          resolved.sources[0] = {
            ...resolved.sources[0],
            company: input.company.trim(),
          };
        }
        if (input.provider && resolved.sources.length === 1) {
          resolved.sources[0] = {
            ...resolved.sources[0],
            provider: input.provider,
          };
        }
        return resolved;
      }
    }
    if (
      input.provider &&
      /^[a-zA-Z0-9_-]{1,100}$/.test(boardField) &&
      (input.company.trim() || boardField)
    ) {
      return {
        sources: [
          {
            company: input.company.trim() || humanizeBoard(boardField),
            provider: input.provider,
            board: boardField,
          },
        ],
        note: "Added employer board.",
        method: "manual",
      };
    }
    const fromBoard = parseBoardUrl(boardField);
    if (fromBoard) {
      return {
        sources: [
          {
            ...fromBoard,
            company: input.company.trim() || fromBoard.company,
            provider: input.provider || fromBoard.provider,
          },
        ],
        note: `Detected ${fromBoard.provider} board “${fromBoard.board}”.`,
        method: "parsed",
      };
    }
    return {
      sources: [] as BoardSpec[],
      note: "Paste a job/careers URL (LinkedIn, Indeed, Greenhouse, etc.) and we’ll auto-fix it.",
      method: "error",
    };
  }

  async rematch(profile: Profile, modes: CareerMode[]) {
    const jobs = await db.job.findMany();
    for (const job of jobs)
      await db.job.update({
        where: { id: job.id },
        data: {
          payload: json(
            matchAll(job.payload as unknown as Job, profile, modes),
          ),
        },
      });
  }

  /** Gemini/rule CV-fit scores for the top active jobs (AI budget conscious). */
  async refreshCvFit(limit = 20) {
    const owner = await this.owner();
    const draft = portfolioDefaults(
      (owner.portfolioDraft || {}) as unknown as Portfolio,
    );
    const cvText = masterCvText(draft);
    if (cvText.trim().length < 40) return;
    const modes = owner.modes as unknown as CareerMode[];
    const jobs = await db.job.findMany({
      where: { active: true, hidden: false },
      orderBy: { discoveredAt: "desc" },
      take: limit,
    });
    const fitSchema = z.object({
      score: z.number(),
      reasons: z.array(z.string()),
      gaps: z.array(z.string()),
      strengths: z.array(z.string()),
      method: z.string().optional(),
    });
    for (const job of jobs) {
      const payload = job.payload as unknown as Job;
      try {
        const fit = (await aiRequest(
          "/v1/jobs/fit",
          {
            cvText,
            job: {
              title: payload.title,
              company: payload.company,
              description: payload.description,
              technologies: payload.technologies,
            },
            useAi: true,
          },
          fitSchema,
        )) as CvFit;
        const matches = { ...(payload.matches || {}) };
        for (const mode of modes) {
          const base = matches[mode.id] || {
            score: 0,
            eligibility: "Needs verification" as const,
            reasons: [],
            gaps: [],
          };
          matches[mode.id] = { ...base, cvFit: fit };
        }
        await db.job.update({
          where: { id: job.id },
          data: { payload: json({ ...payload, matches }) },
        });
      } catch {
        // Keep keyword scores if AI/fit is unavailable.
      }
    }
  }
}
