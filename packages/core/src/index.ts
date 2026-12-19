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
/** Stable answers learned from ATS forms for reuse on later applications. */
export interface AnswerMemoryItem {
  key: string;
  label: string;
  value: string;
  kind: "text" | "yesno" | "select";
  updatedAt: string;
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
  /** Saved ATS answers (visa, agreements, custom questions, voluntary EEO self-ID). */
  answerMemory?: AnswerMemoryItem[];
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
  createdAt?: string;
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
export const ATS_PROVIDERS = ["greenhouse", "lever", "ashby"] as const;
export const SEARCH_PROVIDERS = ["linkedin", "indeed", "jobright"] as const;
export type AtsProvider = (typeof ATS_PROVIDERS)[number];
export type SearchProvider = (typeof SEARCH_PROVIDERS)[number];
export type SourceProvider = AtsProvider | SearchProvider;
export function isSearchProvider(provider: string): provider is SearchProvider {
  return (SEARCH_PROVIDERS as readonly string[]).includes(provider);
}
export interface Source {
  id: string;
  provider: SourceProvider;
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
/** Hard cap for crawl preview + resume generation batches (keeps the UI responsive). */
export const DISCOVER_STUDIO_BATCH_LIMIT = 10;

export function clampDailyTarget(n: unknown): number {
  const v = Math.round(Number(n));
  if (!Number.isFinite(v)) return DISCOVER_STUDIO_BATCH_LIMIT;
  return Math.min(DISCOVER_STUDIO_BATCH_LIMIT, Math.max(1, v));
}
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

const ROLE_FAMILY_RE =
  /\b(engineer|developer|architect|manager|designer|scientist|analyst)\b/i;

function roleFamilyToken(title: string): string | null {
  const m = (title || "").match(ROLE_FAMILY_RE);
  if (!m) return null;
  const raw = m[1].toLowerCase();
  // Engineer/Developer are interchangeable for soft JD retitling.
  if (raw === "engineer" || raw === "developer") return "engineer_developer";
  return raw;
}

function looksLikeRoleHeadline(line: string): boolean {
  const t = (line || "").trim();
  if (!t || t.length >= 140) return false;
  if (/[@]|https?:\/\//i.test(t) || /^\+?\d[\d\s().-]{6,}$/.test(t))
    return false;
  return ROLE_FAMILY_RE.test(t);
}

function roleTitleLeft(line: string): string {
  const t = (line || "").trim();
  const pipe = t.split(/\s+\|\s+/);
  if (pipe.length >= 2) return pipe[0].trim();
  const slash = t.split(/\s+\/\s+/);
  if (slash.length >= 2 && ROLE_FAMILY_RE.test(slash[0])) return slash[0].trim();
  return t.replace(
    /\s+(?:(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+)?(?:19|20)\d{2}.*$/i,
    "",
  ).trim();
}

/** Keep dates / company separators; swap the left-side role title. */
function retitleExperienceHeader(line: string, newTitle: string): string {
  const t = (line || "").trim();
  if (!t || !newTitle.trim()) return t;
  if (/\s+\|\s+/.test(t)) {
    const parts = t.split(/\s+\|\s+/);
    return [newTitle.trim(), ...parts.slice(1)].join(" | ");
  }
  if (/\s+\/\s+/.test(t) && ROLE_FAMILY_RE.test(t.split(/\s+\/\s+/)[0] || "")) {
    const parts = t.split(/\s+\/\s+/);
    return [newTitle.trim(), ...parts.slice(1)].join(" / ");
  }
  const dateMatch = t.match(
    /^(.+?)(\s+(?:(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+)?(?:19|20)\d{2}.*)$/i,
  );
  if (dateMatch) return `${newTitle.trim()}${dateMatch[2]}`;
  return newTitle.trim();
}

export function tailorStudioResumeForJob(
  source: StructuredResume,
  job: Pick<Job, "title" | "description">,
  suggested?: StructuredResume,
) {
  const seededKeywords = extractAtsKeywords(
    `${job.title}\n${job.description}`,
  );
  const boldTerms = Array.from(
    new Map(
      [job.title.trim(), ...seededKeywords]
        .map((t) => t.trim())
        .filter(Boolean)
        .map((t) => [t.toLowerCase(), t] as const),
    ).values(),
  ).slice(0, 40);
  const text = (line: ResumeTextRun[]) => line.map((run) => run.text).join("");
  const isBullet = (line: ResumeTextRun[]) =>
    /^\s*(?:[•*·-]|\d+[.)])\s+/.test(text(line));
  const canReorder = (line: ResumeTextRun[]) =>
    /^\s*[•*·-]\s+/.test(text(line));
  const target = job.title.trim();
  const targetFamily = roleFamilyToken(target);
  let experienceRetitlesLeft = target && targetFamily ? 2 : 0;

  const sections = source.sections.map((section, index) => {
    const lines = section.lines.filter(
      (line) =>
        !/^\s*(?:ATS focus|ATS keywords?|Keyword coverage|Cloud\s*&\s*Platform|Identity\s*&\s*Security|Compliance|Graphics\s*&\s*Imaging|Tools)\s*:/i.test(
          text(line),
        ),
    );
    const suggestedOrder = new Map(
      (
        suggested?.sections.find((entry) => entry.id === section.id)?.lines ||
        []
      ).map((line, position) => [text(line), position]),
    );
    // Always align the header professional title to the JD role.
    if (index === 0 && !section.heading && target) {
      const headline = lines.findIndex((line) => {
        const t = text(line).trim();
        return t && looksLikeRoleHeadline(t);
      });
      if (headline >= 0) lines[headline] = [{ text: target }];
      else {
        const insertAt = lines.findIndex((line) => text(line).trim());
        if (insertAt >= 0) lines.splice(insertAt + 1, 0, [{ text: target }]);
        else lines.unshift([{ text: target }]);
      }
    }
    // Soft-retitle up to 2 most recent experience role headers in the same family.
    if (
      experienceRetitlesLeft > 0 &&
      /experience|employment|work history|professional experience/i.test(
        section.heading || "",
      )
    ) {
      for (let i = 0; i < lines.length && experienceRetitlesLeft > 0; i++) {
        if (isBullet(lines[i])) continue;
        const plain = text(lines[i]).trim();
        if (!plain) continue;
        const left = roleTitleLeft(plain);
        if (!ROLE_FAMILY_RE.test(left)) continue;
        // Skip pure company/location lines without a role token on the left.
        if (
          !/\||\/|(?:19|20)\d{2}|Present/i.test(plain) &&
          plain.length > 80
        )
          continue;
        const leftFamily = roleFamilyToken(left);
        if (!leftFamily || leftFamily !== targetFamily) continue;
        if (left.toLowerCase() === target.toLowerCase()) {
          experienceRetitlesLeft -= 1;
          continue;
        }
        lines[i] = [{ text: retitleExperienceHeader(plain, target) }];
        experienceRetitlesLeft -= 1;
      }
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

  let structured = applyBoldTerms({ ...source, sections }, boldTerms);
  let plainText = plainTextFromStructured(structured);
  let atsFit = scoreAtsFit(plainText, `${job.title}\n${job.description}`, boldTerms);
  if (atsFit.score < 90 && atsFit.missing.length) {
    structured = applyBoldTerms(
      weaveAtsKeywords(structured, atsFit.missing),
      boldTerms,
    );
    plainText = plainTextFromStructured(structured);
    atsFit = scoreAtsFit(
      plainText,
      `${job.title}\n${job.description}`,
      boldTerms,
    );
  }
  return {
    structured,
    plainText,
    boldTerms,
    atsFit,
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
    /^(SUMMARY|SKILLS|EXPERIENCE|EDUCATION|PROJECTS|CERTIFICATIONS|COVER LETTER|PROFESSIONAL SUMMARY|CAREER PROFILE|CAREER SUMMARY|AREAS OF EXPERTISE|PROFESSIONAL EXPERIENCE|WORK EXPERIENCE|TECHNICAL SKILLS|KEY PROJECTS|ADDITIONAL TRAINING|PROFESSIONAL DEVELOPMENT)$/i;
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
  /\b(?:Senior Full-Stack Engineer|Full-Stack Engineer|Full-Stack Developer|Full-Stack|Software Engineer|Backend Engineer|Frontend Engineer|Platform Engineer|Staff Engineer|Principal Engineer|Solutions Architect|AWS|Amazon Web Services|ECS|EKS|EC2|S3|SQS|SNS|Lambda|IAM|CloudFormation|GCP|Google Cloud|Azure|Kubernetes|Docker|Terraform|Ansible|Python|TypeScript|JavaScript|Java|Go|Golang|Rust|C\+\+|C#|\.NET|Node\.?js|React(?:\.js)?|Next\.?js|Vue(?:\.js)?|Angular|NestJS|Express(?:\.js)?|FastAPI|Django|Flask|Spring Boot|LangChain|LangGraph|OpenAI|Claude(?: Code)?|Anthropic|Gemini|RAG|pgvector|PostgreSQL|MySQL|MongoDB|DynamoDB|Redis|Kafka|RabbitMQ|GraphQL|REST|gRPC|CI\/CD|GitHub Actions|GitLab CI|Jenkins|DevOps|MLOps|LLM|NLP|PyTorch|TensorFlow|Helm|Prometheus|Grafana|Datadog|OAuth(?:2)?|OIDC|SAML|SSO|Active Directory|JWT|RBAC|SOC\s?2|HIPAA|ISO\s?13485|DICOM|WebGL|three\.js|Unity(?: WebGL)?|FDA(?:-cleared)?|VR|Authentication|Authorization|Microservices|Serverless|Agile|Scrum)\b/gi;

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
  return /^\s*(ATS\s*focus|ATS\s*keywords?|Keyword\s*coverage|Cloud\s*&\s*Platform|Identity\s*&\s*Security|Compliance|Graphics\s*&\s*Imaging|Tools)\s*:/i.test(
    text,
  );
}

function isRoleTitleKeyword(term: string): boolean {
  return /\b(engineer|developer|architect|manager|designer|scientist|analyst)\b/i.test(
    term,
  );
}

/** Merge terms into the first non-empty skills line (top of Technical Skills). */
function mergeIntoMainSkillsLine(
  skills: ResumeSection,
  terms: string[],
): void {
  const extras = terms
    .map((t) => t.trim())
    .filter(Boolean)
    .filter(
      (t) =>
        !skills.lines.some((line) =>
          linePlain(line).toLowerCase().includes(t.toLowerCase()),
        ),
    );
  if (!extras.length) return;

  // Prefer an existing unlabeled skills line (not "Languages:" style categories we keep).
  let targetIdx = skills.lines.findIndex((line) => {
    const t = linePlain(line).trim();
    return t && !/^[A-Za-z][A-Za-z0-9 &/+.-]{0,40}:\s*/.test(t);
  });
  if (targetIdx < 0) {
    targetIdx = skills.lines.findIndex((line) => linePlain(line).trim());
  }
  if (targetIdx >= 0) {
    const current = linePlain(skills.lines[targetIdx]).replace(/\s*$/, "");
    const sep = /[,·|•]$/.test(current) ? " " : ", ";
    skills.lines[targetIdx] = [
      { text: `${current}${sep}${extras.join(", ")}`, bold: false },
    ];
    // Keep the enriched main line at the top of the skills section.
    if (targetIdx > 0) {
      const [main] = skills.lines.splice(targetIdx, 1);
      skills.lines.unshift(main);
    }
    return;
  }
  skills.lines.unshift([{ text: extras.join(", "), bold: false }]);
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

  const salvagedFromDump: string[] = [];
  const sections = (doc.sections || []).map((s) => ({
    ...s,
    lines: (s.lines || [])
      .map((line) => line.map((r) => ({ ...r })))
      .filter((line) => {
        const plain = linePlain(line);
        if (!isAtsDumpLine(plain)) return true;
        const after = plain.replace(/^[^:]+:\s*/, "").trim();
        if (after) {
          for (const part of after.split(/[,|;·•]/)) {
            const t = part.trim();
            if (t) salvagedFromDump.push(t);
          }
        }
        return false;
      }),
  }));

  let hay = plainTextFromStructured({ ...doc, sections }).toLowerCase();
  const toAdd = [
    ...cleaned.filter((k) => !hay.includes(k.toLowerCase())),
    ...salvagedFromDump.filter((k) => !hay.includes(k.toLowerCase())),
  ];
  // Dedupe case-insensitively while preserving first casing.
  const seen = new Set<string>();
  const uniqueToAdd = toAdd.filter((k) => {
    const key = k.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (!uniqueToAdd.length) return { ...doc, sections };

  let skills =
    sections.find((s) =>
      /skill|technolog|tool|stack|expertise/i.test(s.heading || ""),
    ) || null;
  if (!skills) {
    skills = { id: "skills", heading: "Technical Skills", lines: [] };
    sections.splice(Math.min(2, sections.length), 0, skills);
  }

  // Prefer role titles in experience bullets; tech terms go into the main skills line.
  const roleTerms = uniqueToAdd.filter(isRoleTitleKeyword);
  const techTerms = uniqueToAdd.filter((t) => !isRoleTitleKeyword(t));
  const skillCount = Math.max(1, Math.ceil(techTerms.length * 0.55));
  const skillTerms = techTerms.slice(0, skillCount);
  const experienceTerms = [...techTerms.slice(skillCount), ...roleTerms];

  mergeIntoMainSkillsLine(skills, skillTerms);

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
        // Leftover chunks: fold into the main Technical Skills line.
        const leftover = chunks.slice(roleBreaks.length).flat();
        if (leftover.length) mergeIntoMainSkillsLine(skills, leftover);
      } else {
        experience.lines.push([
          {
            text: `• ${naturalBulletForKeywords(stillMissing, 0)}`,
            bold: false,
          },
        ]);
      }
    } else {
      mergeIntoMainSkillsLine(skills, stillMissing);
    }
  }

  return { ...doc, sections };
}

/** Weave remaining JD keywords until coverage is at least 90% or nothing left to add. */
export function ensureAtsCoverage(
  structured: StructuredResume,
  jdText: string,
  extraKeywords: string[] = [],
): {
  structured: StructuredResume;
  plainText: string;
  atsFit: AtsFitResult;
  changed: boolean;
} {
  let doc = structured;
  let plainText = plainTextFromStructured(doc);
  let atsFit = scoreAtsFit(plainText, jdText, extraKeywords);
  let changed = false;
  if (atsFit.score < 90 && atsFit.missing.length) {
    doc = applyBoldTerms(
      weaveAtsKeywords(doc, atsFit.missing),
      extraKeywords,
    );
    plainText = plainTextFromStructured(doc);
    atsFit = scoreAtsFit(plainText, jdText, extraKeywords);
    changed = true;
  }
  return { structured: doc, plainText, atsFit, changed };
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
/** How aggressively the AI apply loop runs in the Chrome extension. */
export type AutoApplyMode = "off" | "assist" | "autonomous";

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
  /**
   * off = manual only; assist = AI fills + advances after you submit;
   * autonomous = AI fills and clicks Submit when no fields remain (opt-in).
   */
  autoApplyMode?: AutoApplyMode;
  /** Minimum match/cvFit score (0–100) to include a job in the AI apply queue. */
  autoApplyMinScore?: number;
  /** Max autonomous/assist applications per calendar day (UTC). */
  autoApplyDailyCap?: number;
  /** ISO date (YYYY-MM-DD) for the counter below. */
  autoApplyCountDate?: string;
  autoApplyCountToday?: number;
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
      dailyTarget: DISCOVER_STUDIO_BATCH_LIMIT,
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
      autoApplyMode: "off",
      autoApplyMinScore: 70,
      autoApplyDailyCap: DISCOVER_STUDIO_BATCH_LIMIT,
      autoApplyCountDate: "",
      autoApplyCountToday: 0,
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

/**
 * Stable identity tokens for a job URL so listing and apply pages can match
 * even when hosts/paths differ (e.g. jobs.dropbox.com/listing/8443107 vs
 * dropbox.jobs/en/jobs/apply/?id=8443107).
 */
export function jobUrlIdentityKeys(raw: string): string[] {
  try {
    const u = new URL(raw.trim());
    const host = u.hostname.replace(/^www\./i, "").toLowerCase();
    const path = u.pathname.replace(/\/+$/, "") || "/";
    const keys = new Set<string>();
    const greenhouse = /(?:^|\.)greenhouse\.io$/i.test(host);
    const addNum = (value: string | undefined | null) => {
      const id = String(value || "").trim();
      if (/^\d{5,}$/.test(id)) keys.add(`num:${id}`);
    };

    for (const [key, value] of u.searchParams.entries()) {
      if (
        /^(id|job_?id|gh_jid|jid|lid|requisition_?id)$/i.test(key) ||
        (greenhouse && /^token$/i.test(key))
      ) {
        addNum(value);
        if (value.trim()) keys.add(`qid:${key.toLowerCase()}:${value.trim()}`);
      }
      if (/^jr_id$/i.test(key) && value.trim()) {
        keys.add(`slug:${value.trim().toLowerCase()}`);
        keys.add(`qid:jr_id:${value.trim().toLowerCase()}`);
      }
      if (
        greenhouse &&
        /^for$/i.test(key) &&
        /^[a-z0-9_-]{2,100}$/i.test(value.trim())
      ) {
        keys.add(`board:${value.trim().toLowerCase()}`);
      }
    }

    const patterns = [
      /\/jobs\/(\d{5,})(?:\/|$)/i,
      /\/listing\/(\d{5,})(?:\/|$)/i,
      /\/job\/(\d{5,})(?:\/|$)/i,
      /\/positions?\/(\d{5,})(?:\/|$)/i,
      /\/postings?\/([a-f0-9-]{8,})(?:\/|$)/i,
      /\/jobs\/info\/([a-z0-9]{8,})(?:\/|$)/i,
    ];
    for (const pattern of patterns) {
      const match = path.match(pattern);
      if (match?.[1]) {
        if (/^\d+$/.test(match[1])) addNum(match[1]);
        else keys.add(`slug:${match[1].toLowerCase()}`);
      }
    }

    // Brand root so dropbox.jobs and jobs.dropbox.com can share numeric ids safely.
    const parts = host.split(".").filter(Boolean);
    const root =
      parts.length >= 2
        ? parts[parts.length - 2] === "co" && parts.length >= 3
          ? parts[parts.length - 3]
          : parts[parts.length - 2]
        : host;
    if (root) keys.add(`root:${root}`);
    keys.add(`path:${host}${path.toLowerCase()}`);
    return [...keys];
  } catch {
    return [];
  }
}

/** True when two URLs likely refer to the same job posting / apply form. */
export function urlsReferToSameJob(a: string, b: string): boolean {
  if (!a?.trim() || !b?.trim()) return false;
  try {
    const na = canonicalUrl(a);
    const nb = canonicalUrl(b);
    if (na === nb) return true;
  } catch {
    /* fall through */
  }

  const ka = jobUrlIdentityKeys(a);
  const kb = jobUrlIdentityKeys(b);
  if (!ka.length || !kb.length) return false;

  const setB = new Set(kb);
  const sharedNums = ka.filter((k) => k.startsWith("num:") && setB.has(k));
  if (sharedNums.length) {
    const rootA = ka.find((k) => k.startsWith("root:"));
    const rootB = kb.find((k) => k.startsWith("root:"));
    // Same brand root, or either side is a known ATS host — numeric id is enough.
    if (rootA && rootB && rootA === rootB) return true;
    const hosts = [a, b].map((raw) => {
      try {
        return new URL(raw).hostname.replace(/^www\./i, "").toLowerCase();
      } catch {
        return "";
      }
    });
    if (
      hosts.some((h) =>
        /greenhouse\.io|lever\.co|ashbyhq\.com|workday\.com|myworkdayjobs\.com|smartrecruiters\.com|icims\.com|jobvite\.com/i.test(
          h,
        ),
      )
    )
      return true;
    // Among personal saved jobs, shared long numeric ids are unique enough.
    return sharedNums.some((k) => Number(k.slice(4)) >= 10000);
  }

  const sharedSlug = ka.find((k) => k.startsWith("slug:") && setB.has(k));
  if (sharedSlug) return true;

  const jrA = ka
    .filter((k) => k.startsWith("qid:jr_id:"))
    .map((k) => k.slice("qid:jr_id:".length));
  const jrB = kb
    .filter((k) => k.startsWith("qid:jr_id:"))
    .map((k) => k.slice("qid:jr_id:".length));
  if (
    jrA.some((id) => setB.has(`slug:${id}`) || jrB.includes(id)) ||
    jrB.some((id) => new Set(ka).has(`slug:${id}`))
  )
    return true;

  try {
    const ua = new URL(a);
    const ub = new URL(b);
    const ha = ua.hostname.replace(/^www\./i, "").toLowerCase();
    const hb = ub.hostname.replace(/^www\./i, "").toLowerCase();
    if (ha !== hb) return false;
    const idsA = ka.filter((k) => k.startsWith("num:") || k.startsWith("slug:"));
    const idsB = kb.filter((k) => k.startsWith("num:") || k.startsWith("slug:"));
    // Generic apply paths like /embed/job_app are shared across jobs.
    if (idsA.length && idsB.length) return false;
    const pa = ua.pathname.replace(/\/+$/, "");
    const pb = ub.pathname.replace(/\/+$/, "");
    return pa === pb || pa.startsWith(pb) || pb.startsWith(pa);
  } catch {
    return false;
  }
}

export function fingerprint(
  j: Pick<Job, "company" | "title" | "location">,
): string {
  return [j.company, j.title, j.location].map(normalize).join("|");
}

const EEO_LABEL =
  /gender|hispanic|latino|veteran|race|ethnicity|disability|eeo|sexual|pronoun|protected veteran|self-identification|self identification/i;

/** True when a question is voluntary EEO / protected-class self-identification. */
export function isEeoQuestionLabel(label: string) {
  return EEO_LABEL.test(label || "");
}

/**
 * Normalize an ATS question label into a reusable memory key.
 * Company-specific "previously worked at X" keys include the company slug.
 * Voluntary EEO answers are stored under stable eeo_* keys for autofill reuse.
 */
export function answerMemoryKey(label: string, company?: string) {
  const text = normalize(label || "");
  if (!text) return "";
  if (/sponsor|visa/.test(text)) return "visa_sponsorship";
  if (
    (/authori[sz]ed to work|work authori[sz]ation|legally authori[sz]ed|eligible to work/.test(
      text,
    ) &&
      !/united kingdom|\buk\b|\bcanada\b/.test(text)) ||
    /authori[sz]ed to work in (the )?(us|u s|united states)/.test(text)
  )
    return "us_work_authorization";
  if (/employment agreement|post employment|restriction/.test(text))
    return "employment_agreements";
  if (/country of residence|current country|where do you (live|reside)/.test(text))
    return "country_of_residence";
  if (/located in the united kingdom|located in the uk|currently in the uk/.test(text))
    return "located_uk";
  if (/phone country|country code|^country$/.test(text)) return "phone_country";
  if (/prefer|preferred name|name you.d prefer/.test(text)) return "preferred_name";
  if (/gitlab username/.test(text)) return "gitlab_username";
  if (
    /github/.test(text) &&
    !/sdk|library|tracking script|npm|cocoapods|describe your part/.test(text)
  )
    return "github";
  if (
    /^(location city|location|current location|candidate location)$/.test(text) ||
    /^location city\b/.test(text)
  )
    return "location_city";
  if (/linkedin/.test(text)) return "linkedin";
  if (/interview|accessib|adjustment|accommodation/.test(text))
    return "interview_adjustments";
  if (/previously worked|worked at or consulted|former employee/.test(text)) {
    const slug = normalize(company || "").replace(/\s+/g, "_").slice(0, 40);
    return slug ? `previously_worked_${slug}` : "previously_worked";
  }
  // Voluntary self-ID (Gender, Hispanic/Latino, race, veteran, disability, …)
  if (
    /\bgender\b/.test(text) &&
    !/hispanic|latino|race|ethnicity|veteran|disability/.test(text)
  )
    return "eeo_gender";
  if (/hispanic|latino/.test(text)) return "eeo_hispanic_latino";
  if (/\brace\b|ethnicity|racial/.test(text)) return "eeo_race_ethnicity";
  if (/protected veteran|veteran status|\bveteran\b/.test(text))
    return "eeo_veteran";
  if (/\bdisability\b|\bdisabled\b/.test(text)) return "eeo_disability";
  if (/\bpronoun/.test(text)) return "eeo_pronoun";
  if (/sexual orientation/.test(text)) return "eeo_sexual_orientation";
  if (isEeoQuestionLabel(label))
    return `eeo_${text.replace(/\s+/g, "_").slice(0, 60)}`;
  return `q_${text.replace(/\s+/g, "_").slice(0, 80)}`;
}

export function mergeAnswerMemory(
  existing: AnswerMemoryItem[] | undefined,
  incoming: AnswerMemoryItem[],
  limit = 80,
): AnswerMemoryItem[] {
  const map = new Map<string, AnswerMemoryItem>();
  for (const item of existing || []) {
    if (!item?.key || !item.value) continue;
    map.set(item.key, item);
  }
  for (const item of incoming || []) {
    if (!item?.key || !String(item.value || "").trim()) continue;
    map.set(item.key, {
      key: item.key,
      label: String(item.label || item.key).slice(0, 200),
      value: String(item.value).trim().slice(0, 2000),
      kind: item.kind === "yesno" || item.kind === "select" ? item.kind : "text",
      updatedAt: item.updatedAt || new Date().toISOString(),
    });
  }
  return [...map.values()]
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, limit);
}

/** O(1) key → item index for autofill lookups. */
export function indexAnswerMemory(
  memory: AnswerMemoryItem[] | undefined,
): Record<string, AnswerMemoryItem> {
  const index: Record<string, AnswerMemoryItem> = {};
  for (const item of memory || []) {
    if (!item?.key || !item.value) continue;
    index[item.key] = item;
  }
  return index;
}

export function answerMemoryLookup(
  memory: AnswerMemoryItem[] | undefined,
  label: string,
  company?: string,
  index?: Record<string, AnswerMemoryItem>,
) {
  if (!memory?.length && !index) return "";
  const key = answerMemoryKey(label, company);
  if (!key) return "";
  const byKey = index || indexAnswerMemory(memory);
  const direct = byKey[key]?.value;
  if (direct) return direct;
  // Fuzzy: same canonical family without company suffix, or label substring hit.
  const text = normalize(label || "");
  if (!text) return "";
  for (const item of Object.values(byKey)) {
    if (item.key === key) return item.value;
    if (item.key.startsWith(key + "_") || key.startsWith(item.key + "_"))
      return item.value;
    if (
      key === "us_work_authorization" &&
      /authori[sz]ed to work|work authori[sz]ation/.test(
        `${item.key} ${normalize(item.label || "")}`,
      )
    )
      return item.value;
    if (
      key === "github" &&
      /github/.test(`${item.key} ${normalize(item.label || "")}`) &&
      !/sdk|library|tracking script|npm|cocoapods/.test(
        `${item.key} ${normalize(item.label || "")}`,
      ) &&
      /github\.com\//i.test(item.value)
    )
      return item.value;
    if (
      key === "location_city" &&
      /location city|current location|^location$/.test(
        `${normalize(item.label || "")} ${item.key.replace(/_/g, " ")}`,
      )
    )
      return item.value;
    const lab = normalize(item.label || "");
    if (lab && (lab.includes(text) || text.includes(lab)) && lab.length > 8)
      return item.value;
  }
  return "";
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
    prompt?: string;
    keywords?: string[];
    postedWithin?: PostedWithin;
    appliedJobIds?: Set<string>;
    limit?: number;
    now?: number;
  },
): Job[] {
  const title = normalize(opts.title || "");
  const titleTokens = title.split(" ").filter((t) => t.length > 2);
  const promptTokens = normalize(
    [opts.prompt || "", ...(opts.keywords || [])].join(" "),
  )
    .split(" ")
    .filter((t) => t.length > 2)
    .slice(0, 16);
  const applied = opts.appliedJobIds || new Set<string>();
  const limit = clampDailyTarget(opts.limit ?? DISCOVER_STUDIO_BATCH_LIMIT);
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
    let score = m?.cvFit?.score ?? m?.score ?? 0;
    if (promptTokens.length) {
      const hay = normalize(
        `${j.title} ${j.description} ${(j.technologies || []).join(" ")}`,
      );
      const hits = promptTokens.filter((t) => hay.includes(t)).length;
      score += hits * 3;
    }
    return score;
  };
  const titleHit = (j: Job) => {
    if (!titleTokens.length) return true;
    const hay = normalize(`${j.title} ${j.description}`);
    return titleTokens.some((t) => hay.includes(t));
  };
  const promptHit = (j: Job) => {
    if (!promptTokens.length) return true;
    const hay = normalize(
      `${j.title} ${j.description} ${(j.technologies || []).join(" ")}`,
    );
    const hits = promptTokens.filter((t) => hay.includes(t)).length;
    return hits >= Math.min(2, promptTokens.length);
  };
  const workplaceHit = (j: Job) => {
    const wp = jobWorkplace(j);
    if (opts.workplace === "remote") return wp === "remote" || wp === "hybrid";
    return wp === opts.workplace;
  };
  const sortTake = (list: Job[]) =>
    [...list].sort((a, b) => scoreOf(b) - scoreOf(a)).slice(0, limit);
  const full = sortTake(
    base.filter((j) => workplaceHit(j) && titleHit(j) && promptHit(j)),
  );
  if (full.length) return full;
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
  const coverLetter = composeCoverLetter({
    name: profile.name,
    headline: profile.headline,
    skills,
    evidence,
    job,
  });
  return { content, coverLetter, evidenceIds: evidence.map((e) => e.id) };
}

const COVER_HEADING =
  /^(career profile|areas of expertise|professional experience|work experience|key projects|selected projects|education|additional training|technical skills|skills|summary|profile)$/i;
const COVER_PAGE = /^(--\s*\d+\s*of\s*\d+\s*--|.*\|\s*.+\s+\d+)$/i;
const COVER_CONTACT =
  /@|linkedin\.com|github\.com|https?:\/\/|\+\d[\d\s().-]{7,}|\butc[+-]\d/i;

function coverJobTokens(job: Pick<Job, "title" | "description">) {
  return [
    ...new Set(
      normalize(`${job.title} ${job.description || ""}`)
        .split(" ")
        .filter((token) => token.length > 3),
    ),
  ];
}

function isCoverNoise(line: string, name: string, jobTitle: string) {
  const value = line.replace(/^[-–—*•]\s*/, "").trim();
  if (!value) return true;
  if (name && normalize(value) === normalize(name)) return true;
  if (jobTitle && normalize(value) === normalize(jobTitle)) return true;
  if (COVER_HEADING.test(value) || COVER_PAGE.test(value)) return true;
  if (COVER_CONTACT.test(value)) return true;
  if (name && value.toLowerCase().includes(name.toLowerCase()) && value.length < 220)
    return true;
  if (jobTitle && value.includes(jobTitle)) return true;
  if (/\|/.test(value) && value.length < 90) return true;
  if (/^(frontend|backend|cloud|data|security|mobile|devops)[^:]{0,40}:/i.test(value))
    return true;
  return value.length < 36;
}

function unwrapCoverLines(text: string) {
  const lines = String(text || "")
    .split(/\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const out: string[] = [];
  for (const line of lines) {
    const bullet = /^[-–—*•]\s*/.test(line);
    const cleaned = line.replace(/^[-–—*•]\s*/, "").trim();
    const standalone =
      COVER_HEADING.test(cleaned) ||
      COVER_PAGE.test(cleaned) ||
      COVER_CONTACT.test(cleaned) ||
      /\|/.test(cleaned) ||
      /^(frontend|backend|cloud|data|security|mobile|devops)[^:]{0,40}:/i.test(
        cleaned,
      ) ||
      cleaned.length < 36;
    if (!out.length || bullet || standalone) {
      out.push(cleaned);
      continue;
    }
    const prev = out[out.length - 1];
    const prevStandalone =
      COVER_HEADING.test(prev) ||
      COVER_PAGE.test(prev) ||
      COVER_CONTACT.test(prev) ||
      /\|/.test(prev) ||
      /^(frontend|backend|cloud|data|security|mobile|devops)[^:]{0,40}:/i.test(
        prev,
      ) ||
      prev.length < 36;
    if (prev && !prevStandalone && !/[.!?]$/.test(prev)) {
      out[out.length - 1] = `${prev} ${cleaned}`;
    } else out.push(cleaned);
  }
  return out;
}

function coverClaimsFromResume(
  resumeText: string,
  name: string,
  jobTitle: string,
) {
  return unwrapCoverLines(resumeText)
    .map((line) => line.replace(/^(career profile|summary|profile)\s+/i, "").trim())
    .filter((line) => !isCoverNoise(line, name, jobTitle));
}

function coverClaimsFromEvidence(evidence: Evidence[]) {
  const claims: string[] = [];
  for (const item of evidence) {
    for (const line of unwrapCoverLines(item.text || "")) {
      if (isCoverNoise(line, "", "")) continue;
      claims.push(line);
    }
  }
  return claims;
}

function rankCoverClaims(claims: string[], job: Pick<Job, "title" | "description">) {
  const tokens = coverJobTokens(job);
  const seen = new Set<string>();
  const action =
    /^(developed|built|designed|implemented|engineered|worked|supported|led|created|integrated|orchestrated|wrote|architected|improved|reduced|managed|directed)\b/i;
  return claims
    .map((claim) => {
      const hay = normalize(claim);
      let score = tokens.filter((token) => hay.includes(token)).length;
      if (action.test(claim)) score += 6;
      if (/\b(python|fastapi|api|backend|postgresql|pytest|pipeline|evaluation)\b/i.test(claim))
        score += 4;
      if (/^[^:]{2,40}:\s/.test(claim) && !action.test(claim)) score -= 5;
      return { claim, score };
    })
    .filter((row) => {
      const key = normalize(row.claim);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => b.score - a.score || b.claim.length - a.claim.length)
    .map((row) => row.claim);
}

function coverSkills(
  skills: string[],
  haystack: string,
  job: Pick<Job, "title" | "description">,
) {
  const pool = [
    ...skills,
    ...[
      "Python",
      "FastAPI",
      "Node.js",
      "TypeScript",
      "PostgreSQL",
      "REST",
      "GraphQL",
      "Docker",
      "Kubernetes",
      "pytest",
      "Jest",
    ].filter((skill) =>
      new RegExp(`\\b${skill.replace(".", "\\.")}\\b`, "i").test(haystack),
    ),
  ];
  const unique: string[] = [];
  for (const skill of pool) {
    const value = skill.trim();
    if (!value) continue;
    if (unique.some((item) => normalize(item) === normalize(value))) continue;
    unique.push(value);
  }
  const jobText = `${job.title} ${job.description || ""}`;
  return unique
    .sort(
      (a, b) =>
        Number(new RegExp(`\\b${b.replace(".", "\\.")}\\b`, "i").test(jobText)) -
        Number(new RegExp(`\\b${a.replace(".", "\\.")}\\b`, "i").test(jobText)),
    )
    .slice(0, 6);
}

export function isWeakCoverLetter(
  letter: string,
  job?: Pick<Job, "title" | "company">,
) {
  const text = String(letter || "").trim();
  if (!text) return true;
  if (COVER_CONTACT.test(text)) return true;
  const paragraphs = text
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (
    job?.title &&
    paragraphs.some((line) => normalize(line) === normalize(job.title))
  )
    return true;
  const body = paragraphs.filter(
    (line) =>
      !/^dear\b/i.test(line) &&
      !/^best regards,?$/i.test(line) &&
      !/^i am applying for\b/i.test(line) &&
      !/^i would welcome a conversation\b/i.test(line),
  );
  const substantial = body.filter((line) => line.length >= 80);
  return substantial.length < 2;
}

export function composeCoverLetter(opts: {
  name: string;
  headline?: string;
  skills?: string[];
  evidence?: Evidence[];
  resumeText?: string;
  job: Pick<Job, "title" | "company" | "description">;
}) {
  const name = (opts.name || "Candidate").trim();
  const job = opts.job;
  const resumeClaims = coverClaimsFromResume(
    opts.resumeText || "",
    name,
    job.title,
  );
  const evidenceClaims = coverClaimsFromEvidence(opts.evidence || []);
  const ranked = rankCoverClaims(
    [...resumeClaims, ...evidenceClaims],
    job,
  );
  const profileClaimRaw =
    ranked.find((claim) => /years of professional experience/i.test(claim)) ||
    ranked.find((claim) => claim.length > 120 && /experience/i.test(claim));
  const profileClaim = profileClaimRaw
    ? profileClaimRaw.split(/(?<=\.)\s+/).slice(0, 2).join(" ")
    : "";
  const action =
    /^(developed|built|designed|implemented|engineered|worked|supported|led|created|integrated|orchestrated|wrote|architected|improved|reduced|managed|directed)\b/i;
  const bodyClaims = ranked
    .filter((claim) => claim !== profileClaimRaw)
    .filter((claim) => claim.length >= 48 && claim.length <= 280)
    .filter(
      (claim) =>
        action.test(claim) ||
        /\b(python|fastapi|api|backend|postgres|pytest|pipeline)/i.test(claim),
    )
    .slice(0, 3);
  const haystack = [
    opts.resumeText || "",
    ...(opts.evidence || []).map((item) => item.text),
    ...(opts.skills || []),
  ].join("\n");
  const skills = coverSkills(opts.skills || [], haystack, job);
  const headline = (opts.headline || "").trim();
  const openingBits = [
    `I am applying for the ${job.title} role at ${job.company}.`,
  ];
  if (profileClaim) openingBits.push(profileClaim.endsWith(".") ? profileClaim : `${profileClaim}.`);
  else if (headline && normalize(headline) !== normalize(job.title)) {
    openingBits.push(
      skills.length
        ? `I am a ${headline.toLowerCase()} with experience in ${skills.join(", ")}.`
        : `I am a ${headline.toLowerCase()}.`,
    );
  } else if (skills.length) {
    openingBits.push(`My background includes ${skills.join(", ")}.`);
  }
  const paragraphs = [
    "Dear Hiring Team,",
    "",
    openingBits.join(" "),
    "",
    ...bodyClaims.flatMap((claim) => [claim, ""]),
    `I would welcome a conversation about how this experience could support the ${job.title} work at ${job.company}.`,
    "",
    "Best regards,",
    name,
  ];
  return paragraphs.join("\n").replace(/\n{3,}/g, "\n\n").trim();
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
