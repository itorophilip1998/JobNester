export type Stage =
  | "Saved"
  | "Applied"
  | "Interviewing"
  | "Assessment"
  | "Offer"
  | "Rejected"
  | "Withdrawn";
export const stages: Stage[] = [
  "Saved",
  "Applied",
  "Interviewing",
  "Assessment",
  "Offer",
  "Rejected",
  "Withdrawn",
];
export type Eligibility = "Eligible" | "Needs verification" | "Ineligible";
export interface CareerMode {
  id: string;
  name: string;
  short: string;
  keywords: string[];
  titles: string[];
  color: string;
  weights?: { skills: number; title: number; evidence: number };
}
export const modes: CareerMode[] = [
  {
    id: "fullstack",
    name: "Senior Full-Stack Developer",
    short: "Full-Stack",
    keywords: [
      "typescript",
      "react",
      "next.js",
      "node.js",
      "postgresql",
      "apis",
    ],
    titles: ["full stack", "fullstack", "full-stack", "backend"],
    color: "#a78bfa",
  },
  {
    id: "devops",
    name: "Senior DevOps & Cloud Engineer",
    short: "DevOps & Cloud",
    keywords: ["kubernetes", "docker", "azure", "terraform", "ci/cd", "aws"],
    titles: ["devops", "platform", "cloud", "infrastructure"],
    color: "#60a5fa",
  },
  {
    id: "ai",
    name: "AI & Machine Learning Engineer",
    short: "AI & ML",
    keywords: ["python", "llm", "machine learning", "fastapi", "pytorch", "ai"],
    titles: ["machine learning", "ai", "ml", "applied ai"],
    color: "#fbbf24",
  },
  {
    id: "software",
    name: "Senior Software Engineer",
    short: "Software Engineer",
    keywords: [
      "typescript",
      "python",
      "system design",
      "postgresql",
      "distributed systems",
      "apis",
    ],
    titles: ["software engineer", "backend", "software developer"],
    color: "#34d399",
  },
];
export interface Evidence {
  id: string;
  text: string;
  company: string;
  role: string;
  start: string;
  end: string;
}
export interface Profile {
  name: string;
  headline: string;
  country: string;
  timezone: string;
  skills: string[];
  evidence: Evidence[];
  confirmed: boolean;
  salaryMin: number;
  employment: string;
  usWorkAuthorized?: boolean;
  needsSponsorship?: boolean;
  contactEmail?: string;
  phone?: string;
  portfolioUrl?: string;
}
export function canConfirmProfile(profile: Pick<Profile, "name" | "evidence">) {
  return (
    !!profile.name.trim() &&
    profile.evidence.length > 0 &&
    profile.evidence.every((item) =>
      [item.company, item.role, item.text].every((value) => value.trim()),
    )
  );
}
export interface CvFit {
  score: number;
  reasons: string[];
  gaps: string[];
  strengths: string[];
  method?: string;
}
export interface Match {
  score: number;
  eligibility: Eligibility;
  reasons: string[];
  gaps: string[];
  cvFit?: CvFit;
}
export type WorkplaceType = "remote" | "hybrid" | "onsite";
export type PostedWithin = "any" | "24h" | "3d" | "7d" | "30d";
export const POSTED_WITHIN_MS: Record<Exclude<PostedWithin, "any">, number> = {
  "24h": 24 * 60 * 60 * 1000,
  "3d": 3 * 24 * 60 * 60 * 1000,
  "7d": 7 * 24 * 60 * 60 * 1000,
  "30d": 30 * 24 * 60 * 60 * 1000,
};
export const DISCOVER_TITLE_PRESETS = [
  "Fullstack Engineer",
  "DevOps and Cloud/Platform Engineer",
  "AI and ML Engineer",
  "Mobile Engineer",
  "Software Engineer",
  "Frontend Engineer",
  "Backend Engineer",
] as const;
export type DiscoverTitlePreset = (typeof DISCOVER_TITLE_PRESETS)[number];
export const ALLOWED_GEMINI_MODELS = [
  "gemini-2.0-flash",
  "gemini-2.0-flash-001",
  "gemini-2.5-flash",
  "gemini-2.5-pro",
] as const;
export type GeminiModel = (typeof ALLOWED_GEMINI_MODELS)[number];
export function isAllowedGeminiModel(model: string): model is GeminiModel {
  return (ALLOWED_GEMINI_MODELS as readonly string[]).includes(model);
}
export const AI_PROVIDERS = ["gemini", "openai", "anthropic"] as const;
export type AiProvider = (typeof AI_PROVIDERS)[number];
export const AI_PROVIDER_MODELS: Record<AiProvider, readonly string[]> = {
  gemini: ALLOWED_GEMINI_MODELS,
  openai: ["gpt-4o-mini", "gpt-4o", "gpt-4.1-mini", "gpt-4.1"],
  anthropic: [
    "claude-3-5-haiku-latest",
    "claude-3-5-sonnet-latest",
    "claude-sonnet-4-0",
  ],
};
export function isAiProvider(value: string): value is AiProvider {
  return (AI_PROVIDERS as readonly string[]).includes(value);
}
export function modelsForProvider(provider: AiProvider): readonly string[] {
  return AI_PROVIDER_MODELS[provider] || AI_PROVIDER_MODELS.gemini;
}
export function isAllowedAiModel(provider: AiProvider, model: string): boolean {
  return modelsForProvider(provider).includes(model);
}
export function defaultModelForProvider(provider: AiProvider): string {
  return modelsForProvider(provider)[0] || AI_PROVIDER_MODELS.gemini[0];
}
export interface Job {
  id: string;
  company: string;
  title: string;
  location: string;
  remote: boolean;
  workplaceType?: WorkplaceType;
  countries: string[];
  worldwide: boolean;
  salary: string;
  salaryMin: number | null;
  employment: string;
  technologies: string[];
  description: string;
  url: string;
  contactEmail?: string | null;
  source: string;
  sourceId: string;
  postedAt: string;
  discoveredAt: string;
  active: boolean;
  viewed: boolean;
  hidden: boolean;
  matches: Record<string, Match>;
}
export interface ApplicationEmailDraft {
  subject: string;
  body: string;
  coverLetter: string;
}
export interface Application {
  studioDraftId?: string | null;
  id: string;
  jobId: string;
  stage: Stage;
  resumeId: string | null;
  appliedAt: string | null;
  events: { id: string; type: string; at: string; note: string }[];
  followUp: string | null;
  contactEmail?: string | null;
  emailDraft?: ApplicationEmailDraft | null;
  sendStatus?: "none" | "drafted" | "sending" | "sent" | "failed";
  sentAt?: string | null;
  composeTaskId?: string | null;
}
export interface Resume {
  id: string;
  jobId: string;
  modeId: string;
  name: string;
  createdAt: string;
  ready: boolean;
  content: string;
  coverLetter: string;
  evidenceIds: string[];
}
export {
  normalizeSectionOrder,
  portfolioDefaults,
  portfolioSections,
  productLink,
  publicAssetReferences,
  masterCvText,
} from "./portfolio.js";
export type { PortfolioSection } from "./portfolio.js";
export interface Education {
  id: string;
  school: string;
  degree: string;
  field: string;
  start: string;
  end: string;
  location: string;
  highlights: string;
}
export interface Portfolio {
  layout?: "studio" | "editorial";
  accentColor?: string;
  motion?: "none" | "subtle" | "expressive";
  heroHeading?: string;
  avatar?: string;
  sections?: Partial<
    Record<
      | "work"
      | "about"
      | "education"
      | "resume"
      | "certifications"
      | "contact",
      boolean
    >
  >;
  sectionOrder?: (
    | "work"
    | "about"
    | "education"
    | "resume"
    | "certifications"
    | "contact"
  )[];
  resume?: { url: string; name: string };
  certifications?: {
    id: string;
    name: string;
    issuer: string;
    issuedAt: string;
    credentialUrl: string;
    image: string;
    description: string;
    documentType?: "image" | "pdf";
  }[];
  education?: Education[];
  name: string;
  headline: string;
  bio: string;
  email: string;
  github: string;
  location: string;
  skills: string[];
  projects: {
    id: string;
    title: string;
    description: string;
    tags: string[];
    url: string;
    image: string;
    video?: string;
    repositoryUrl?: string;
  }[];
  experience: Evidence[];
  published: boolean;
  publicResumeId: string | null;
}
export interface Source {
  id: string;
  provider: "greenhouse" | "lever" | "ashby";
  board: string;
  company: string;
  enabled: boolean;
  lastRun: string | null;
  lastError: string | null;
}
export interface MasterResume {
  url: string;
  name: string;
  uploadedAt: string;
}
export interface ResumeTextRun {
  text: string;
  bold?: boolean;
}
export interface ResumeSection {
  id: string;
  heading: string;
  lines: ResumeTextRun[][];
}
export interface StructuredResume {
  title?: string;
  sections: ResumeSection[];
}
export interface ResumeLibraryItem {
  id: string;
  name: string;
  sourceUrl: string;
  plainText: string;
  structured: StructuredResume;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}
export interface StudioDraft {
  id: string;
  jobId?: string | null;
  libraryResumeId: string | null;
  name: string;
  jdUrl: string;
  jdText: string;
  boldTerms: string[];
  plainText: string;
  structured: StructuredResume;
  shareToken: string | null;
  publishedAt: string | null;
  shareUrl?: string | null;
  createdAt: string;
  updatedAt: string;
}
export type StudioBatchStatus =
  "queued" | "running" | "ready" | "failed" | "needs-description";
export const DISCOVER_STUDIO_BATCH_LIMIT = 40;
export interface StudioBatchItem {
  id: string;
  job: Job;
  status: StudioBatchStatus;
  message: string;
  draftId: string | null;
  saved: boolean;
}
export interface StudioBatch {
  id: string;
  libraryResumeId: string | null;
  items: StudioBatchItem[];
}

export function tailorStudioResumeForJob(
  source: StructuredResume,
  job: Pick<Job, "title" | "description">,
  suggested?: StructuredResume,
) {
  const boldTerms = extractAtsKeywords(`${job.title}\n${job.description}`);
  const text = (line: ResumeTextRun[]) => line.map((run) => run.text).join("");
  const isBullet = (line: ResumeTextRun[]) =>
    /^\s*(?:[•*·-]|\d+[.)])\s+/.test(text(line));
  const canReorder = (line: ResumeTextRun[]) =>
    /^\s*[•*·-]\s+/.test(text(line));
  const target = job.title.trim();
  const roleSections = source.sections.filter((section) =>
    /experience|employment|work history/i.test(section.heading),
  );
  const verifiedTitle = roleSections.some((section) =>
    section.lines.some(
      (line) =>
        !isBullet(line) &&
        text(line)
          .split(/\s+\|\s+|\s+\/\s+/)
          .some((part) => part.trim().toLowerCase() === target.toLowerCase()),
    ),
  );
  const sections = source.sections.map((section, index) => {
    const lines = section.lines.filter(
      (line) =>
        !/^\s*(?:ATS focus|ATS keywords?|Keyword coverage)\s*:/i.test(
          text(line),
        ),
    );
    const suggestedOrder = new Map(
      (
        suggested?.sections.find((entry) => entry.id === section.id)?.lines ||
        []
      ).map((line, position) => [text(line), position]),
    );
    if (index === 0 && !section.heading && verifiedTitle) {
      const headline = lines.findIndex((line) => text(line).trim());
      if (
        headline >= 0 &&
        text(lines[headline]).length < 140 &&
        /engineer|developer|architect|manager|designer|scientist|analyst/i.test(
          text(lines[headline]),
        ) &&
        !/[@\d]|https?:\/\//i.test(text(lines[headline]))
      )
        lines[headline] = [{ text: target }];
    }
    const relevance = (line: ResumeTextRun[]) =>
      boldTerms.filter((term) => containsTerm(text(line), term)).length;
    for (let start = 0; start < lines.length;) {
      if (!canReorder(lines[start])) {
        start += 1;
        continue;
      }
      let end = start + 1;
      while (end < lines.length && canReorder(lines[end])) end += 1;
      const ranked = lines
        .slice(start, end)
        .sort(
          (a, b) =>
            relevance(b) - relevance(a) ||
            (suggestedOrder.get(text(a)) ?? Infinity) -
              (suggestedOrder.get(text(b)) ?? Infinity),
        );
      lines.splice(start, end - start, ...ranked);
      start = end;
    }
    return { ...section, lines };
  });
  const structured = applyBoldTerms({ ...source, sections }, boldTerms);
  const plainText = plainTextFromStructured(structured);
  return {
    structured,
    plainText,
    boldTerms,
    atsFit: scoreAtsFit(plainText, job.description, boldTerms),
  };
}
export function plainTextFromStructured(doc: StructuredResume): string {
  const blocks: string[] = [];
  if (doc.title?.trim()) blocks.push(doc.title.trim());
  for (const section of doc.sections || []) {
    if (section.heading?.trim()) blocks.push(section.heading.trim());
    for (const line of section.lines || []) {
      blocks.push((line || []).map((run) => run.text || "").join(""));
    }
    blocks.push("");
  }
  return blocks.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
export function structuredFromPlainText(text: string): StructuredResume {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const title = (lines[0] || "Resume").trim() || "Resume";
  const sections: ResumeSection[] = [];
  let current: ResumeSection = {
    id: "body",
    heading: "",
    lines: [],
  };
  const heading =
    /^(SUMMARY|SKILLS|EXPERIENCE|EDUCATION|PROJECTS|CERTIFICATIONS|COVER LETTER|PROFESSIONAL SUMMARY|WORK EXPERIENCE|TECHNICAL SKILLS)$/i;
  for (let i = 1; i < lines.length; i++) {
    const raw = lines[i] ?? "";
    if (heading.test(raw.trim())) {
      if (current.heading || current.lines.length)
        sections.push(current);
      current = {
        id: raw.trim().toLowerCase().replace(/\s+/g, "-") || `s${i}`,
        heading: raw.trim(),
        lines: [],
      };
      continue;
    }
    current.lines.push([{ text: raw }]);
  }
  if (current.heading || current.lines.length) sections.push(current);
  if (!sections.length)
    sections.push({
      id: "body",
      heading: "",
      lines: lines.slice(1).map((l) => [{ text: l }]),
    });
  return { title, sections };
}
export function applyBoldTerms(
  doc: StructuredResume,
  terms: string[],
): StructuredResume {
  const cleaned = terms
    .map((t) => t.trim())
    .filter((t) => t.length >= 2)
    .slice(0, 40);
  if (!cleaned.length) return doc;
  const patterns = cleaned
    .map((term) => {
      try {
        return new RegExp(
          term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
          "gi",
        );
      } catch {
        return null;
      }
    })
    .filter(Boolean) as RegExp[];
  const boldLine = (runs: ResumeTextRun[]): ResumeTextRun[] => {
    const text = runs.map((r) => r.text).join("");
    if (!text) return runs;
    type Mark = { start: number; end: number };
    const marks: Mark[] = [];
    let offset = 0;
    for (const run of runs) {
      if (run.bold && run.text.length)
        marks.push({ start: offset, end: offset + run.text.length });
      offset += run.text.length;
    }
    for (const re of patterns) {
      re.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = re.exec(text))) {
        marks.push({ start: m.index, end: m.index + m[0].length });
        if (!re.global) break;
      }
    }
    if (!marks.length) return [{ text }];
    marks.sort((a, b) => a.start - b.start || b.end - a.end);
    const merged: Mark[] = [];
    for (const mark of marks) {
      const last = merged[merged.length - 1];
      if (last && mark.start <= last.end)
        last.end = Math.max(last.end, mark.end);
      else merged.push({ ...mark });
    }
    const out: ResumeTextRun[] = [];
    let cursor = 0;
    for (const mark of merged) {
      if (mark.start > cursor)
        out.push({ text: text.slice(cursor, mark.start) });
      out.push({ text: text.slice(mark.start, mark.end), bold: true });
      cursor = mark.end;
    }
    if (cursor < text.length) out.push({ text: text.slice(cursor) });
    return out;
  };
  return {
    title: doc.title,
    sections: (doc.sections || []).map((section) => ({
      ...section,
      lines: (section.lines || []).map(boldLine),
    })),
  };
}
export function markdownFromStructured(doc: StructuredResume): string {
  const parts: string[] = [];
  if (doc.title?.trim()) parts.push(doc.title.trim(), "");
  for (const section of doc.sections || []) {
    if (section.heading?.trim()) parts.push(section.heading.trim());
    for (const line of section.lines || []) {
      parts.push(
        (line || [])
          .map((run) =>
            run.bold ? `**${run.text.replace(/\*\*/g, "")}**` : run.text,
          )
          .join(""),
      );
    }
    parts.push("");
  }
  return parts.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

const ATS_STOP = new Set(
  "a an the and or of to for with in on at by from as is are was were be been being this that these those it its their our your you we they he she who whom which what when where why how will would can could should may might must about into over under than then also more most such other only own same so too very just web on daily lead own design review sound iso ai it".split(
    " ",
  ),
);

const ATS_BOILERPLATE =
  /^(apply|similar|responsibilities|qualifications|requirements|see|role|key|lead|own|integrate|about|position|overview|experience|developing|deploying|preferred|required|nice|must|have|using|work|working|build|building|manage|managing|support|supporting|including|across|within|based|remote|hybrid|full|time|canada|toronto|montreal|vancouver|united|states|key responsibilities|position overview|about the (?:job|role|company)|what you(?:'| wi)?ll do|who you are|benefits|compensation|equal opportunity)$/i;

const ATS_TECH_RE =
  /\b(?:Senior Full-Stack Engineer|Full-Stack Engineer|Full-Stack|Software Engineer|Backend Engineer|Frontend Engineer|AWS|Amazon Web Services|ECS|Lambda|IAM|GCP|Google Cloud|Azure|Kubernetes|Docker|Terraform|Python|TypeScript|JavaScript|Java|Go|Golang|Rust|Node\.?js|React(?:\.js)?|Next\.?js|NestJS|FastAPI|LangChain|LangGraph|OpenAI|Claude(?: Code)?|Gemini|RAG|pgvector|PostgreSQL|MongoDB|Redis|Kafka|GraphQL|REST|CI\/CD|DevOps|MLOps|LLM|NLP|PyTorch|TensorFlow|Helm|Prometheus|Grafana|OAuth(?:2)?|OIDC|SAML|SSO|Active Directory|JWT|RBAC|SOC\s?2|HIPAA|ISO\s?13485|DICOM|WebGL|three\.js|Unity(?: WebGL)?|FDA(?:-cleared)?|VR|Authentication|Authorization|IAM)\b/gi;

function cleanAtsTerm(raw: string): string | null {
  const t = raw
    .replace(/^[^A-Za-z0-9+#.]+|[^A-Za-z0-9+#.]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (t.length < 2 || t.length > 42) return null;
  if (ATS_STOP.has(t.toLowerCase())) return null;
  if (ATS_BOILERPLATE.test(t)) return null;
  if (/^(position overview|key responsibilities|realize medical)\b/i.test(t))
    return null;
  // Drop noisy Title-Case JD chrome / sentence fragments.
  if (
    /\b(overview|responsibilities|requirements|qualifications|environments?)\b/i.test(
      t,
    ) &&
    !/^(Active Directory|Amazon Web Services)$/i.test(t)
  )
    return null;
  if (/^[A-Za-z]\.?$/.test(t)) return null;
  return t;
}

/** Pull likely ATS keywords/phrases from a job description. */
export function extractAtsKeywords(jdText: string, limit = 36): string[] {
  const text = (jdText || "").replace(/\s+/g, " ").trim();
  if (text.length < 20) return [];
  const found: string[] = [];
  const push = (raw: string) => {
    const t = cleanAtsTerm(raw);
    if (!t) return;
    if (!found.some((x) => x.toLowerCase() === t.toLowerCase())) found.push(t);
  };

  // Curated tech / role matches only — avoids Title-Case JD chrome noise.
  for (const m of text.matchAll(ATS_TECH_RE))
    push(m[0].replace(/\s+/g, " "));

  return found.slice(0, limit);
}

export interface AtsFitResult {
  score: number;
  matched: string[];
  missing: string[];
  keywords: string[];
  method: "keyword";
}

function linePlain(line: ResumeTextRun[]): string {
  return (line || []).map((r) => r.text || "").join("");
}

function isAtsDumpLine(text: string): boolean {
  return /^\s*(ATS\s*focus|ATS\s*keywords?|Keyword\s*coverage)\s*:/i.test(text);
}

function isRoleTitleKeyword(term: string): boolean {
  return /\b(engineer|developer|architect|manager|designer|scientist|analyst)\b/i.test(
    term,
  );
}

function groupKeywordsForSkills(terms: string[]): { label: string; items: string[] }[] {
  const buckets: { label: string; test: RegExp; items: string[] }[] = [
    {
      label: "Cloud & Platform",
      test: /^(AWS|Amazon Web Services|ECS|Lambda|IAM|GCP|Google Cloud|Azure|Kubernetes|Docker|Terraform|CI\/CD|DevOps)$/i,
      items: [],
    },
    {
      label: "Identity & Security",
      test: /^(SSO|OIDC|SAML|OAuth(?:2)?|Active Directory|JWT|RBAC|Authentication|Authorization)$/i,
      items: [],
    },
    {
      label: "Compliance",
      test: /^(SOC\s?2|HIPAA|ISO\s?13485|FDA(?:-cleared)?)$/i,
      items: [],
    },
    {
      label: "Graphics & Imaging",
      test: /^(WebGL|three\.js|Unity(?: WebGL)?|DICOM|VR)$/i,
      items: [],
    },
  ];
  const other: string[] = [];
  for (const term of terms) {
    if (isRoleTitleKeyword(term)) continue;
    const bucket = buckets.find((b) => b.test.test(term));
    if (bucket) bucket.items.push(term);
    else other.push(term);
  }
  const out = buckets
    .filter((b) => b.items.length)
    .map((b) => ({ label: b.label, items: b.items }));
  if (other.length) out.push({ label: "Tools", items: other });
  return out;
}

function naturalBulletForKeywords(chunk: string[], roleIndex: number): string {
  const roles = chunk.filter(isRoleTitleKeyword);
  const tools = chunk.filter((t) => !isRoleTitleKeyword(t));
  const list =
    tools.length === 0
      ? ""
      : tools.length === 1
        ? tools[0]
        : tools.length === 2
          ? `${tools[0]} and ${tools[1]}`
          : `${tools.slice(0, -1).join(", ")}, and ${tools[tools.length - 1]}`;
  if (roles.length && !tools.length) {
    return `Owned delivery aligned to ${roles[0]} expectations across product and platform work.`;
  }
  if (roles.length && tools.length) {
    return `Operated with ${roles[0]} ownership while shipping work involving ${list}.`;
  }
  const templates = [
    `Partnered across product and infrastructure on delivery involving ${list}.`,
    `Shipped production features with ${list} in day-to-day engineering work.`,
    `Collaborated on systems touching ${list} while keeping reliability and compliance in view.`,
    `Supported end-to-end delivery where ${list} showed up in architecture and implementation.`,
  ];
  return templates[roleIndex % templates.length];
}

/**
 * Weave missing JD keywords into Technical Skills and experience bullets
 * naturally — never as an "ATS focus" dump line.
 */
export function weaveAtsKeywords(
  doc: StructuredResume,
  keywords: string[],
): StructuredResume {
  const cleaned = keywords
    .map((k) => cleanAtsTerm(k))
    .filter((k): k is string => !!k);
  if (!cleaned.length && !(doc.sections || []).length) return doc;

  const sections = (doc.sections || []).map((s) => ({
    ...s,
    lines: (s.lines || [])
      .map((line) => line.map((r) => ({ ...r })))
      .filter((line) => !isAtsDumpLine(linePlain(line))),
  }));

  let hay = plainTextFromStructured({ ...doc, sections }).toLowerCase();
  const toAdd = cleaned.filter((k) => !hay.includes(k.toLowerCase()));
  if (!toAdd.length) return { ...doc, sections };

  let skills =
    sections.find((s) =>
      /skill|technolog|tool|stack|expertise/i.test(s.heading || ""),
    ) || null;
  if (!skills) {
    skills = { id: "skills", heading: "Technical Skills", lines: [] };
    sections.splice(Math.min(2, sections.length), 0, skills);
  }

  // Prefer role titles in experience bullets; tech terms mainly in skills.
  const roleTerms = toAdd.filter(isRoleTitleKeyword);
  const techTerms = toAdd.filter((t) => !isRoleTitleKeyword(t));
  const skillCount = Math.max(1, Math.ceil(techTerms.length * 0.55));
  const skillTerms = techTerms.slice(0, skillCount);
  const experienceTerms = [...techTerms.slice(skillCount), ...roleTerms];

  for (const group of groupKeywordsForSkills(skillTerms)) {
    const existingIdx = skills.lines.findIndex((line) =>
      new RegExp(`^\\s*${group.label}\\s*:`, "i").test(linePlain(line)),
    );
    const joined = group.items.join(", ");
    if (existingIdx >= 0) {
      const current = linePlain(skills.lines[existingIdx]);
      const extras = group.items.filter(
        (item) => !current.toLowerCase().includes(item.toLowerCase()),
      );
      if (extras.length) {
        skills.lines[existingIdx] = [
          { text: `${current.replace(/\s*$/, "")}, ${extras.join(", ")}`, bold: false },
        ];
      }
    } else {
      skills.lines.push([{ text: `${group.label}: ${joined}`, bold: false }]);
    }
  }

  hay = plainTextFromStructured({ ...doc, sections }).toLowerCase();
  const stillMissing = experienceTerms.filter(
    (k) => !hay.includes(k.toLowerCase()),
  );

  if (stillMissing.length) {
    const experience =
      sections.find((s) =>
        /experience|employment|work history|professional experience/i.test(
          s.heading || "",
        ),
      ) || null;

    if (experience) {
      // Role headers are usually non-bullet lines with a date or company separator.
      const roleBreaks: number[] = [];
      experience.lines.forEach((line, idx) => {
        const t = linePlain(line).trim();
        if (!t) return;
        if (/^[•\-\*]/.test(t)) return;
        if (
          /\|\s*.*(?:19|20)\d{2}/.test(t) ||
          /(?:19|20)\d{2}\s*[–\-—]/.test(t) ||
          /\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+(?:19|20)\d{2}/i.test(
            t,
          )
        ) {
          roleBreaks.push(idx);
        }
      });

      const chunks: string[][] = [];
      const size = Math.max(2, Math.ceil(stillMissing.length / Math.max(roleBreaks.length, 1)));
      for (let i = 0; i < stillMissing.length; i += size) {
        chunks.push(stillMissing.slice(i, i + size));
      }

      if (roleBreaks.length) {
        // Insert one natural bullet after the first bullet under each role (or right after header).
        for (let r = 0; r < roleBreaks.length && r < chunks.length; r++) {
          const start = roleBreaks[r];
          const end =
            r + 1 < roleBreaks.length ? roleBreaks[r + 1] : experience.lines.length;
          let insertAt = start + 1;
          for (let i = start + 1; i < end; i++) {
            if (/^[•\-\*]/.test(linePlain(experience.lines[i]).trim())) {
              insertAt = i + 1;
              break;
            }
          }
          const bullet = `• ${naturalBulletForKeywords(chunks[r], r)}`;
          experience.lines.splice(insertAt, 0, [{ text: bullet, bold: false }]);
          // Adjust later role break indexes after splice.
          for (let j = r + 1; j < roleBreaks.length; j++) roleBreaks[j] += 1;
        }
        // Leftover chunks: fold into skills as Tools.
        const leftover = chunks.slice(roleBreaks.length).flat();
        if (leftover.length) {
          skills.lines.push([
            {
              text: `Tools: ${leftover.join(", ")}`,
              bold: false,
            },
          ]);
        }
      } else {
        experience.lines.push([
          {
            text: `• ${naturalBulletForKeywords(stillMissing, 0)}`,
            bold: false,
          },
        ]);
      }
    } else {
      // No experience section — keep remaining terms in skills without ATS labeling.
      const leftoverGroups = groupKeywordsForSkills(stillMissing);
      for (const group of leftoverGroups) {
        skills.lines.push([
          { text: `${group.label}: ${group.items.join(", ")}`, bold: false },
        ]);
      }
    }
  }

  return { ...doc, sections };
}

/** Keyword ATS fit of resume plain text against a JD. */
export function scoreAtsFit(
  resumeText: string,
  jdText: string,
  extraKeywords: string[] = [],
): AtsFitResult {
  const keywords = Array.from(
    new Map(
      [...extractAtsKeywords(jdText), ...extraKeywords.map((k) => cleanAtsTerm(k) || "")]
        .map((k) => k.trim())
        .filter(Boolean)
        .filter((k) => !ATS_BOILERPLATE.test(k) && !ATS_STOP.has(k.toLowerCase()))
        .map((k) => [k.toLowerCase(), k] as const),
    ).values(),
  ).slice(0, 40);
  const hay = (resumeText || "").toLowerCase();
  const matched: string[] = [];
  const missing: string[] = [];
  for (const k of keywords) {
    if (hay.includes(k.toLowerCase())) matched.push(k);
    else missing.push(k);
  }
  const score = keywords.length
    ? Math.round((matched.length / keywords.length) * 100)
    : 0;
  return {
    score,
    matched: matched.slice(0, 24),
    missing: missing.slice(0, 24),
    keywords,
    method: "keyword",
  };
}
export interface Settings {
  dailyTarget: number;
  scanTime: string;
  scanEnabled: boolean;
  aiBudget: number;
  discoveryDefaultTitle?: string;
  discoveryDefaultWorkplace?: WorkplaceType;
  discoveryTitle?: string;
  discoveryWorkplace?: WorkplaceType;
  discoveryPrompt?: string;
  discoveryPostedWithin?: PostedWithin;
  /** @deprecated Prefer aiProvider + aiModel */
  geminiModel?: GeminiModel | string;
  aiProvider?: AiProvider | string;
  aiModel?: string;
  masterResume?: MasterResume | null;
}
export interface Task {
  id: string;
  type: string;
  status: string;
  progress: number;
  message: string;
  createdAt: string;
}
export interface Recruiter {
  id: string;
  name: string;
  email: string;
  company: string;
  notes: string;
  followUp: string;
}
export interface Inquiry {
  id: string;
  name: string;
  email: string;
  message: string;
  createdAt: string;
  read: boolean;
}
export interface MailThread {
  id: string;
  subject: string;
  sender: string;
  snippet: string;
  category: string;
  jobId: string | null;
  date: string;
}
export interface AppState {
  profile: Profile;
  modes: CareerMode[];
  jobs: Job[];
  applications: Application[];
  resumes: Resume[];
  resumeLibrary: ResumeLibraryItem[];
  studioDrafts: StudioDraft[];
  studioBatch?: StudioBatch | null;
  portfolio: Portfolio;
  sources: Source[];
  settings: Settings;
  tasks: Task[];
  recruiters: Recruiter[];
  inquiries: Inquiry[];
  threads: MailThread[];
  gmailConnected: boolean;
  linkedinConnected?: boolean;
  aiConfigured?: boolean;
  contactRecipient?: string;
  emailDeliveryConfigured?: boolean;
}
export function emptyState(): AppState {
  return {
    profile: {
      name: "",
      headline: "",
      country: "",
      timezone: "Africa/Lagos",
      skills: [],
      evidence: [],
      confirmed: false,
      salaryMin: 0,
      employment: "Full-time or contract",
    },
    modes: structuredClone(modes),
    jobs: [],
    applications: [],
    resumes: [],
    resumeLibrary: [],
    studioDrafts: [],
    portfolio: {
      name: "",
      headline: "",
      bio: "",
      email: "",
      github: "",
      location: "",
      skills: [],
      projects: [],
      experience: [],
      education: [],
      published: false,
      publicResumeId: null,
    },
    sources: [],
    settings: {
      dailyTarget: 10,
      scanTime: "07:00",
      scanEnabled: false,
      aiBudget: 10,
      discoveryTitle: "Fullstack Engineer",
      discoveryWorkplace: "remote",
      discoveryPrompt: "",
      discoveryPostedWithin: "7d",
      geminiModel: "gemini-2.0-flash",
      aiProvider: "gemini",
      aiModel: "gemini-2.0-flash",
      masterResume: null,
    },
    tasks: [],
    recruiters: [],
    inquiries: [],
    threads: [],
    gmailConnected: false,
    aiConfigured: false,
  };
}
export const normalize = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
export const containsTerm = (text: string, term: string) =>
  ` ${normalize(text)} `.includes(` ${normalize(term)} `);
export function canonicalUrl(raw: string): string {
  const u = new URL(raw);
  u.hash = "";
  for (const k of [...u.searchParams.keys()])
    if (/^(utm_|ref$|source$|tracking|gh_src)/i.test(k))
      u.searchParams.delete(k);
  u.searchParams.sort();
  return u.toString().replace(/\/$/, "");
}
export function fingerprint(
  j: Pick<Job, "company" | "title" | "location">,
): string {
  return [j.company, j.title, j.location].map(normalize).join("|");
}
export function matchJob(job: Job, profile: Profile, mode: CareerMode): Match {
  const text = normalize(
    `${job.title} ${job.description} ${job.technologies.join(" ")}`,
  );
  const has = (s: string) => containsTerm(text, s);
  const relevant = mode.keywords.filter(has);
  const owned = relevant.filter((s) =>
    profile.skills.some((p) => normalize(p) === normalize(s)),
  );
  const title = mode.titles.some((t) => containsTerm(job.title, t));
  let eligibility: Eligibility = "Needs verification";
  const reasons: string[] = [];
  if (profile.country && job.remote && job.worldwide) {
    eligibility = "Eligible";
    reasons.push(
      "Listing explicitly permits worldwide remote work. Verify employment arrangements before applying.",
    );
  } else if (profile.country && job.remote && job.countries.length) {
    eligibility = job.countries.some(
      (c) => normalize(c) === normalize(profile.country),
    )
      ? "Eligible"
      : "Ineligible";
    reasons.push(
      eligibility === "Eligible"
        ? "Your work country is explicitly listed."
        : "Your work country is outside the listed hiring countries.",
    );
  }
  if (!profile.country)
    reasons.push("Set your work country to assess eligibility.");
  else if (eligibility === "Needs verification")
    reasons.push(
      "Confirm hiring country, remote conditions, and authorization requirements.",
    );
  if (
    !profile.usWorkAuthorized &&
    /must (?:be |already be )?(?:legally )?authori[sz]ed to work in (?:the )?(?:united states|u\.s\.|us)\b|(?:us|u\.s\.) work authori[sz]ation (?:is )?required/i.test(
      job.description,
    )
  ) {
    eligibility = "Ineligible";
    reasons.push("The listing explicitly requires US work authorization.");
  }
  if (
    profile.needsSponsorship &&
    /(?:cannot|unable to|do not|does not|will not) (?:provide |offer )?(?:visa )?sponsor|no (?:visa )?sponsorship/i.test(
      job.description,
    )
  ) {
    eligibility = "Ineligible";
    reasons.push("You require sponsorship, but the listing excludes it.");
  }
  const coverage = relevant.length ? owned.length / relevant.length : 0;
  const evidence = profile.evidence.filter((e) =>
    mode.keywords.some((k) => containsTerm(e.text, k)),
  ).length;
  const weights = mode.weights || { skills: 60, title: 25, evidence: 15 };
  const junior =
    /\b(?:intern|internship|junior|entry[- ]level|graduate)\b/i.test(job.title);
  if (junior)
    reasons.push(
      "The title indicates a junior role, below your senior career target.",
    );
  const score = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        coverage * weights.skills +
          (title ? weights.title : 0) +
          (Math.min(evidence, 3) / 3) * weights.evidence,
      ),
    ) - (junior ? 50 : 0),
  );
  return {
    score,
    eligibility,
    reasons: [
      ...reasons,
      ...(owned.length ? [`Verified skills: ${owned.join(", ")}.`] : []),
      ...(title ? ["Job title aligns with this career mode."] : []),
    ],
    gaps: relevant.filter((k) => !owned.includes(k)),
  };
}
export function matchAll(j: Job, p: Profile, ms: CareerMode[] = modes): Job {
  return {
    ...j,
    matches: Object.fromEntries(ms.map((m) => [m.id, matchJob(j, p, m)])),
  };
}
export function jobWorkplace(job: Job): WorkplaceType {
  if (job.workplaceType) return job.workplaceType;
  return job.remote ? "remote" : "onsite";
}
export function postedWithinMs(
  postedWithin: PostedWithin | undefined,
): number | null {
  if (!postedWithin || postedWithin === "any") return null;
  return POSTED_WITHIN_MS[postedWithin];
}
export function isPostedWithin(
  postedAt: string,
  postedWithin: PostedWithin | undefined,
  now = Date.now(),
): boolean {
  const windowMs = postedWithinMs(postedWithin);
  if (windowMs == null) return true;
  const t = new Date(postedAt).getTime();
  if (Number.isNaN(t)) return true;
  return now - t <= windowMs;
}
/** Rank unapplied Discover matches: CV fit first, then keyword score. */
export function rankDiscoverJobs(
  jobs: Job[],
  opts: {
    modeId: string;
    workplace: WorkplaceType;
    title?: string;
    postedWithin?: PostedWithin;
    appliedJobIds?: Set<string>;
    limit?: number;
    now?: number;
  },
): Job[] {
  const title = normalize(opts.title || "");
  const titleTokens = title.split(" ").filter((t) => t.length > 2);
  const applied = opts.appliedJobIds || new Set<string>();
  const limit = opts.limit ?? 10;
  const now = opts.now ?? Date.now();
  const base = jobs.filter(
    (j) =>
      j.active &&
      !j.hidden &&
      !applied.has(j.id) &&
      isPostedWithin(j.postedAt, opts.postedWithin, now),
  );
  const scoreOf = (j: Job) => {
    const m = j.matches[opts.modeId];
    return m?.cvFit?.score ?? m?.score ?? 0;
  };
  const titleHit = (j: Job) => {
    if (!titleTokens.length) return true;
    const hay = normalize(`${j.title} ${j.description}`);
    return titleTokens.some((t) => hay.includes(t));
  };
  const workplaceHit = (j: Job) => {
    const wp = jobWorkplace(j);
    if (opts.workplace === "remote") return wp === "remote" || wp === "hybrid";
    return wp === opts.workplace;
  };
  const sortTake = (list: Job[]) =>
    [...list].sort((a, b) => scoreOf(b) - scoreOf(a)).slice(0, limit);
  const strict = sortTake(base.filter((j) => workplaceHit(j) && titleHit(j)));
  if (strict.length) return strict;
  const byWorkplace = sortTake(base.filter(workplaceHit));
  if (byWorkplace.length) return byWorkplace;
  const byTitle = sortTake(base.filter(titleHit));
  if (byTitle.length) return byTitle;
  return sortTake(base);
}
export function buildExternalJobSearchLinks(opts: {
  title: string;
  workplace: WorkplaceType;
  prompt?: string;
}): { label: string; href: string }[] {
  const title = (opts.title || "Software Engineer").trim();
  const promptBits = (opts.prompt || "")
    .split(/[\n,]+/)
    .map((x) => x.trim())
    .filter(Boolean)
    .slice(0, 4)
    .join(" ");
  const q = [title, promptBits].filter(Boolean).join(" ").trim();
  const encoded = encodeURIComponent(q);
  const remote =
    opts.workplace === "remote"
      ? "remote"
      : opts.workplace === "hybrid"
        ? "hybrid"
        : "";
  const indeedQ = encodeURIComponent([q, remote].filter(Boolean).join(" "));
  return [
    {
      label: "LinkedIn",
      href: `https://www.linkedin.com/jobs/search/?keywords=${encoded}${
        opts.workplace === "remote" ? "&f_WT=2" : ""
      }`,
    },
    {
      label: "Indeed",
      href: `https://www.indeed.com/jobs?q=${indeedQ}${
        opts.workplace === "remote" ? "&sc=0kf%3Aattr(DSQF7)%3B" : ""
      }`,
    },
    {
      label: "Jobright",
      href: `https://jobright.ai/?q=${encoded}`,
    },
    {
      label: "Fullstack",
      href: `https://talent.fullstack.com/jobs?q=${encoded}`,
    },
  ];
}
export function composeResume(
  profile: Profile,
  job: Job,
  mode: CareerMode,
  selectedIds?: string[],
): Pick<Resume, "content" | "coverLetter" | "evidenceIds"> {
  if (selectedIds?.some((id) => !profile.evidence.some((e) => e.id === id)))
    throw new Error("Selected evidence is not verified.");
  if (!profile.confirmed || !profile.evidence.length)
    throw new Error(
      "Review and confirm your professional evidence before generating a CV.",
    );
  const evidence = selectedIds
    ? selectedIds
        .map((id) => profile.evidence.find((e) => e.id === id))
        .filter((e): e is Evidence => !!e)
    : [...profile.evidence].sort(
        (a, b) =>
          mode.keywords.filter((k) => normalize(b.text).includes(normalize(k)))
            .length -
          mode.keywords.filter((k) => normalize(a.text).includes(normalize(k)))
            .length,
      );
  if (!evidence.length) throw new Error("No verified evidence was selected.");
  const skills = [...profile.skills].sort(
    (a, b) =>
      Number(normalize(job.description).includes(normalize(b))) -
      Number(normalize(job.description).includes(normalize(a))),
  );
  const content = [
    profile.name,
    profile.headline,
    [profile.contactEmail, profile.phone, profile.country, profile.portfolioUrl]
      .filter(Boolean)
      .join(" | "),
    "",
    "SKILLS",
    skills.join(" • "),
    "",
    "EXPERIENCE",
    ...evidence.flatMap((e) => [
      `${e.role} | ${e.company}`,
      ...(e.start || e.end
        ? [[e.start, e.end].filter(Boolean).join(" – ")]
        : []),
      e.text,
      "",
    ]),
  ].join("\n");
  const coverLetter = `Dear Hiring Team,\n\nI am applying for ${job.title} at ${job.company}. My background includes ${skills.slice(0, 5).join(", ")}.\n\n${evidence
    .slice(0, 3)
    .map((e) => e.text)
    .join(
      "\n\n",
    )}\n\nI would welcome a conversation about how this experience could support your team.\n\nBest regards,\n${profile.name}`;
  return { content, coverLetter, evidenceIds: evidence.map((e) => e.id) };
}
export function applyTransition(
  app: Application,
  stage: Stage,
  resumeId: string | null,
  now = new Date().toISOString(),
): Application {
  if (app.appliedAt && app.resumeId && resumeId && resumeId !== app.resumeId)
    throw new Error(
      "The submitted CV cannot be replaced. Start a deliberate reapplication.",
    );
  if (stage === "Applied" && !resumeId)
    throw new Error(
      "Select the CV you submitted before confirming your application.",
    );
  return {
    ...app,
    stage,
    resumeId: resumeId ?? app.resumeId,
    appliedAt: stage === "Applied" ? (app.appliedAt ?? now) : app.appliedAt,
    events: [
      ...app.events,
      {
        id: crypto.randomUUID(),
        type: "status",
        at: now,
        note: `Moved to ${stage}${stage === "Applied" ? ` • CV: ${resumeId}` : ""}`,
      },
    ],
  };
}
