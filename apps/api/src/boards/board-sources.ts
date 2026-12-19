import {
  isSearchProvider,
  type SearchProvider,
  type Source,
  type SourceProvider,
} from "@jobnester/core";

export type BoardProvider = "greenhouse" | "lever" | "ashby";

export type BoardSpec = {
  company: string;
  provider: SourceProvider;
  board: string;
};

/** Curated public ATS boards — used for seeding and “search beyond” crawls. */
export const CURATED_BOARDS: BoardSpec[] = [
  { company: "Stripe", provider: "greenhouse", board: "stripe" },
  { company: "Airbnb", provider: "greenhouse", board: "airbnb" },
  { company: "Discord", provider: "greenhouse", board: "discord" },
  { company: "Cloudflare", provider: "greenhouse", board: "cloudflare" },
  { company: "Datadog", provider: "greenhouse", board: "datadog" },
  { company: "Figma", provider: "greenhouse", board: "figma" },
  { company: "GitLab", provider: "greenhouse", board: "gitlab" },
  { company: "HashiCorp", provider: "greenhouse", board: "hashicorp" },
  { company: "MongoDB", provider: "greenhouse", board: "mongodb" },
  { company: "Plaid", provider: "greenhouse", board: "plaid" },
  { company: "Reddit", provider: "greenhouse", board: "reddit" },
  { company: "Robinhood", provider: "greenhouse", board: "robinhood" },
  { company: "Dropbox", provider: "greenhouse", board: "dropbox" },
  { company: "Twilio", provider: "greenhouse", board: "twilio" },
  { company: "Airbnb", provider: "greenhouse", board: "airbnb" },
  { company: "Coinbase", provider: "greenhouse", board: "coinbase" },
  { company: "Brex", provider: "greenhouse", board: "brex" },
  { company: "Flexport", provider: "greenhouse", board: "flexport" },
  { company: "Instacart", provider: "greenhouse", board: "instacart" },
  { company: "Coursera", provider: "greenhouse", board: "coursera" },
  { company: "Duolingo", provider: "greenhouse", board: "duolingo" },
  { company: "Rippling", provider: "greenhouse", board: "rippling" },
  { company: "Scale AI", provider: "greenhouse", board: "scaleai" },
  { company: "Anthropic", provider: "ashby", board: "anthropic" },
  { company: "Notion", provider: "ashby", board: "notion" },
  { company: "Linear", provider: "ashby", board: "linear" },
  { company: "Vercel", provider: "ashby", board: "vercel" },
  { company: "OpenAI", provider: "ashby", board: "openai" },
  { company: "Ramp", provider: "ashby", board: "ramp" },
  { company: "Retool", provider: "ashby", board: "retool" },
  { company: "Airtable", provider: "ashby", board: "airtable" },
  { company: "Mercury", provider: "ashby", board: "mercury" },
  { company: "Cursor", provider: "ashby", board: "cursor" },
  { company: "Perplexity", provider: "ashby", board: "perplexity-ai" },
  { company: "Hugging Face", provider: "ashby", board: "huggingface" },
  { company: "Replicate", provider: "ashby", board: "replicate" },
  { company: "Shopify", provider: "ashby", board: "shopify" },
  { company: "Spotify", provider: "lever", board: "spotify" },
  { company: "Netflix", provider: "lever", board: "netflix" },
  { company: "Atlassian", provider: "lever", board: "atlassian" },
  { company: "Palantir", provider: "lever", board: "palantir" },
  { company: "Twitch", provider: "lever", board: "twitch" },
  { company: "Lyft", provider: "lever", board: "lyft" },
  { company: "Wiz", provider: "lever", board: "wiz" },
  { company: "Snyk", provider: "lever", board: "snyk" },
  { company: "Miro", provider: "lever", board: "miro" },
  { company: "Canva", provider: "lever", board: "canva" },
];

export const STARTER_SOURCES: BoardSpec[] = CURATED_BOARDS.slice(0, 8);

const BOARD_KEY = (p: string, b: string) => `${p}:${b}`.toLowerCase();

/** Dedupe curated list (keeps first). */
export function uniqueBoards(list: BoardSpec[]): BoardSpec[] {
  const seen = new Set<string>();
  const out: BoardSpec[] = [];
  for (const row of list) {
    const key = BOARD_KEY(row.provider, row.board);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(row);
  }
  return out;
}

const KNOWN_COMPANY_NAMES: Record<string, string> = {
  accenturefederalservices: "Accenture Federal Services",
  scaleai: "Scale AI",
  "perplexity-ai": "Perplexity",
  huggingface: "Hugging Face",
  jobright: "Jobright",
  linkedin: "LinkedIn",
  indeed: "Indeed",
  glassdoor: "Glassdoor",
};

export function isAggregatorHost(host: string): boolean {
  return /(^|\.)(linkedin\.com|indeed\.com|jobright\.ai|glassdoor\.com|ziprecruiter\.com|wellfound\.com|angel\.co|levels\.fyi|provn\.co|otta\.com|hired\.com)$/i.test(
    host.replace(/^www\./, ""),
  );
}

export function searchProviderFromHost(host: string): SearchProvider | null {
  const clean = host.replace(/^www\./, "").toLowerCase();
  if (/(^|\.)linkedin\.com$/i.test(clean)) return "linkedin";
  if (/(^|\.)indeed\.com$/i.test(clean) || /(^|\.)simplyhired\.com$/i.test(clean))
    return "indeed";
  if (/(^|\.)jobright\.ai$/i.test(clean)) return "jobright";
  return null;
}

export function isSearchableAggregatorHost(host: string): boolean {
  return !!searchProviderFromHost(host);
}

const SEARCH_COMPANY: Record<SearchProvider, string> = {
  linkedin: "LinkedIn",
  indeed: "Indeed",
  jobright: "Jobright",
};

function slugQuery(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80);
}

/** Turn a LinkedIn / Indeed / Jobright URL into a searchable source. */
export function parseSearchSource(raw: string): BoardSpec | null {
  const text = (raw || "").trim();
  if (!text) return null;
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  if (url.username || url.password) return null;
  const provider = searchProviderFromHost(url.hostname);
  if (!provider) return null;
  const keywords =
    url.searchParams.get("keywords") ||
    url.searchParams.get("q") ||
    url.searchParams.get("query") ||
    "";
  const board = slugQuery(keywords) || "search";
  return {
    company: SEARCH_COMPANY[provider],
    provider,
    board: /^[a-z0-9-]{1,80}$/.test(board) ? board : "search",
  };
}

export function isSearchBoard(spec: { provider: string }): boolean {
  return isSearchProvider(spec.provider);
}

const HOST_SKIP = new Set([
  "www",
  "www2",
  "jobs",
  "job",
  "careers",
  "career",
  "boards",
  "board",
  "apply",
  "applications",
  "recruiting",
  "talent",
  "hire",
  "hiring",
]);
const TLD_SKIP = new Set([
  "com",
  "io",
  "ai",
  "co",
  "uk",
  "jobs",
  "net",
  "org",
  "app",
  "dev",
  "hr",
]);

export function extractCareerUrls(text: string): string[] {
  const found = String(text || "").match(
    /https?:\/\/[^\s<>"']+|www\.[^\s<>"']+|(?:^|[\s(,])((?:www\.)?(?:linkedin\.com|indeed\.com|jobright\.ai|simplyhired\.com)(?:\/[^\s<>"']*)?)/gi,
  );
  if (!found) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of found) {
    const cleaned = raw.replace(/^[,\s(]+/, "").replace(/[),.;]+$/g, "");
    const href = /^https?:\/\//i.test(cleaned) ? cleaned : `https://${cleaned}`;
    try {
      const url = new URL(href);
      if (url.username || url.password) continue;
      const key = url.toString();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(key);
    } catch {
      /* skip */
    }
  }
  return out;
}

/** Brand slugs inferred from a company careers host or path. */
export function careerBoardCandidates(raw: string): string[] {
  const text = (raw || "").trim();
  if (!text) return [];
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return [];
  }
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  if (isAggregatorHost(host)) return [];
  const labels = host.split(".").filter(Boolean);
  const slugs: string[] = [];
  const add = (value: string) => {
    const slug = value.toLowerCase().replace(/[^a-z0-9_-]/g, "");
    if (slug.length >= 2 && slug.length <= 100 && !slugs.includes(slug))
      slugs.push(slug);
  };
  for (const label of labels) {
    if (HOST_SKIP.has(label) || TLD_SKIP.has(label)) continue;
    add(label);
  }
  const pathBoard = url.pathname.match(
    /^\/(?:careers?|jobs?|openings?|positions?)\/([a-zA-Z0-9_-]{2,100})/i,
  );
  if (pathBoard?.[1] && !/^\d+$/.test(pathBoard[1])) add(pathBoard[1]);
  const embedFor = url.searchParams.get("for");
  if (embedFor) add(embedFor);
  return slugs.slice(0, 4);
}

export function greenhouseJobId(raw: string): string {
  try {
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    const ghJid =
      url.searchParams.get("gh_jid") ||
      (/greenhouse\.io$/i.test(host) ? url.searchParams.get("token") || "" : "");
    if (/^\d{4,}$/.test(ghJid)) return ghJid;
    const pathId = url.pathname.match(/\/(?:listing|jobs?)\/(\d{4,})(?:\/|$)/i);
    return pathId?.[1] || "";
  } catch {
    return "";
  }
}

export function parseBoardUrl(raw: string): BoardSpec | null {
  const text = (raw || "").trim();
  if (!text) return null;
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  const path = url.pathname.replace(/\/+$/, "");

  const embedFor = url.searchParams.get("for");
  if (embedFor && /greenhouse\.io$/i.test(host) && /^[a-zA-Z0-9_-]+$/.test(embedFor)) {
    return {
      company: humanizeBoard(embedFor),
      provider: "greenhouse",
      board: embedFor,
    };
  }

  // https://boards.greenhouse.io/{board}
  // https://job-boards.greenhouse.io/{board}/jobs/{id}?…
  let m = /^(?:job-)?boards\.greenhouse\.io$/i.test(host)
    ? path.match(/^\/([a-zA-Z0-9_-]+)/)
    : null;
  if (m && !/^(embed|jobs)$/i.test(m[1])) {
    return {
      company: humanizeBoard(m[1]),
      provider: "greenhouse",
      board: m[1],
    };
  }

  // https://api.greenhouse.io/v1/boards/{board}/jobs
  m = path.match(/\/v1\/boards\/([a-zA-Z0-9_-]+)/i);
  if (m && /greenhouse/i.test(host)) {
    return {
      company: humanizeBoard(m[1]),
      provider: "greenhouse",
      board: m[1],
    };
  }

  // https://jobs.lever.co/{board}[/…]
  m = /^jobs\.lever\.co$/i.test(host) ? path.match(/^\/([a-zA-Z0-9_-]+)/) : null;
  if (m) {
    return {
      company: humanizeBoard(m[1]),
      provider: "lever",
      board: m[1],
    };
  }

  // https://api.lever.co/v0/postings/{board}
  m = path.match(/\/v0\/postings\/([a-zA-Z0-9_-]+)/i);
  if (m && /lever/i.test(host)) {
    return {
      company: humanizeBoard(m[1]),
      provider: "lever",
      board: m[1],
    };
  }

  // https://jobs.ashbyhq.com/{board}[/…]
  m = /^jobs\.ashbyhq\.com$/i.test(host)
    ? path.match(/^\/([a-zA-Z0-9_-]+)/)
    : null;
  if (m) {
    return {
      company: humanizeBoard(m[1]),
      provider: "ashby",
      board: m[1],
    };
  }

  // https://api.ashbyhq.com/posting-api/job-board/{board}
  m = path.match(/\/job-board\/([a-zA-Z0-9_-]+)/i);
  if (m && /ashby/i.test(host)) {
    return {
      company: humanizeBoard(m[1]),
      provider: "ashby",
      board: m[1],
    };
  }

  return null;
}

export function humanizeBoard(slug: string) {
  const key = slug.toLowerCase();
  if (KNOWN_COMPANY_NAMES[key]) return KNOWN_COMPANY_NAMES[key];
  return slug
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}

export function boardsNotIn(
  candidates: BoardSpec[],
  existing: { provider: string; board: string }[],
  limit: number,
): BoardSpec[] {
  const have = new Set(
    existing.map((s) => BOARD_KEY(s.provider, s.board)),
  );
  return uniqueBoards(candidates)
    .filter((c) => !have.has(BOARD_KEY(c.provider, c.board)))
    .slice(0, Math.max(0, limit));
}

export function toCrawlSource(
  spec: BoardSpec,
  id = `ephemeral:${spec.provider}:${spec.board}`,
): Source {
  return {
    id,
    provider: spec.provider,
    board: spec.board,
    company: spec.company,
    enabled: true,
    lastRun: null,
    lastError: null,
  };
}
