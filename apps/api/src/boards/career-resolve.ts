import {
  careerBoardCandidates,
  greenhouseJobId,
  humanizeBoard,
  isAggregatorHost,
  parseBoardUrl,
  type BoardProvider,
  type BoardSpec,
} from "./board-sources.js";

const UA = "JobNester/0.1 (personal career manager)";

async function fetchJson(url: string): Promise<unknown | null> {
  try {
    const response = await fetch(url, {
      headers: { Accept: "application/json", "User-Agent": UA },
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return null;
    const length = Number(response.headers.get("content-length") || 0);
    if (length > 8_000_000) return null;
    return await response.json();
  } catch {
    return null;
  }
}

async function boardLooksLive(provider: BoardProvider, board: string) {
  if (!/^[a-zA-Z0-9_-]{1,100}$/.test(board)) return false;
  const slug = encodeURIComponent(board);
  if (provider === "greenhouse") {
    const data = await fetchJson(
      `https://boards-api.greenhouse.io/v1/boards/${slug}/jobs`,
    );
    return Array.isArray((data as { jobs?: unknown })?.jobs);
  }
  if (provider === "lever") {
    const data = await fetchJson(
      `https://api.lever.co/v0/postings/${slug}?mode=json`,
    );
    return Array.isArray(data);
  }
  const data = await fetchJson(
    `https://api.ashbyhq.com/posting-api/job-board/${slug}`,
  );
  return Array.isArray((data as { jobs?: unknown })?.jobs);
}

async function greenhouseJobExists(board: string, jobId: string) {
  if (!jobId) return false;
  const data = await fetchJson(
    `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(board)}/jobs/${encodeURIComponent(jobId)}`,
  );
  return !!(data && typeof data === "object" && (data as { id?: unknown }).id);
}

function spec(company: string, provider: BoardProvider, board: string): BoardSpec {
  return {
    company: company || humanizeBoard(board),
    provider,
    board,
  };
}

/**
 * Turn a company careers / listing / apply URL into a crawlable ATS board.
 * Uses official Greenhouse/Lever/Ashby JSON feeds — not aggregator scraping.
 */
export async function resolveCareerBoard(raw: string): Promise<{
  sources: BoardSpec[];
  note: string;
  method: string;
} | null> {
  const text = (raw || "").trim();
  if (!text) return null;

  const parsed = parseBoardUrl(text);
  if (parsed) {
    return {
      sources: [parsed],
      note: `Detected ${parsed.provider} board “${parsed.board}”.`,
      method: "parsed",
    };
  }

  let host = "";
  try {
    host = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`)
      .hostname.replace(/^www\./, "")
      .toLowerCase();
  } catch {
    return null;
  }
  if (!host || isAggregatorHost(host)) return null;

  const candidates = careerBoardCandidates(text);
  if (!candidates.length) return null;
  const jobId = greenhouseJobId(text);

  for (const board of candidates) {
    if (jobId && (await greenhouseJobExists(board, jobId))) {
      return {
        sources: [spec(humanizeBoard(board), "greenhouse", board)],
        note: `Matched this careers URL to the ${humanizeBoard(board)} Greenhouse board.`,
        method: "career-url",
      };
    }
  }

  for (const board of candidates) {
    for (const provider of ["greenhouse", "lever", "ashby"] as const) {
      if (await boardLooksLive(provider, board)) {
        return {
          sources: [spec(humanizeBoard(board), provider, board)],
          note: `Matched ${host} to the ${humanizeBoard(board)} ${provider} careers board.`,
          method: "career-url",
        };
      }
    }
  }

  return null;
}
