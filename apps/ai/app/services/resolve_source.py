"""Resolve an arbitrary careers/job URL into crawlable ATS board sources."""
from __future__ import annotations

import re
from typing import Any
from urllib.parse import urlparse

from app.services.llm import llm_json

SYSTEM = """You turn a pasted job/careers URL into crawlable JobNester employer sources.

JobNester can ONLY crawl public ATS JSON boards:
- greenhouse (boards-api.greenhouse.io)
- lever (api.lever.co)
- ashby (api.ashbyhq.com)

Return ONLY JSON:
{"sources":[{"company":string,"provider":"greenhouse"|"lever"|"ashby","board":string}],"note":string,"method":"parsed"|"mapped"|"suggested"}

Rules:
- board = ATS board slug only (letters, numbers, _ or -). Never a full URL or job id.
- If the URL is Greenhouse/Lever/Ashby, extract the board slug and a clean company name.
- If the URL is LinkedIn, Indeed, Jobright, Provn, Workday, or a generic company careers page, do NOT invent fake board slugs.
  Instead suggest 1–3 real companies that use Greenhouse/Lever/Ashby and are relevant to the role/domain in the URL or title hint.
- Prefer well-known tech employers with known public boards when mapping aggregators.
- note should briefly explain what you did (e.g. "Mapped Jobright to crawlable employer boards").
- Never return linkedin/indeed/jobright as provider.
"""

AGGREGATOR_HOSTS = re.compile(
    r"(linkedin\.com|indeed\.com|jobright\.ai|glassdoor\.com|ziprecruiter\.com|"
    r"wellfound\.com|angel\.co|levels\.fyi|provn\.co|otta\.com|hired\.com)",
    re.I,
)

FALLBACK_BY_HINT: list[dict[str, str]] = [
    {"company": "Accenture", "provider": "greenhouse", "board": "accenturefederalservices"},
    {"company": "Datadog", "provider": "greenhouse", "board": "datadog"},
    {"company": "Figma", "provider": "greenhouse", "board": "figma"},
    {"company": "OpenAI", "provider": "ashby", "board": "openai"},
    {"company": "Ramp", "provider": "ashby", "board": "ramp"},
    {"company": "Stripe", "provider": "greenhouse", "board": "stripe"},
    {"company": "Spotify", "provider": "lever", "board": "spotify"},
    {"company": "Atlassian", "provider": "lever", "board": "atlassian"},
]


def _clean_board(raw: str) -> str:
    t = (raw or "").strip()
    if "://" in t or "/" in t:
        t = t.rstrip("/").split("/")[-1]
    t = re.sub(r"[^a-zA-Z0-9_-]", "", t)
    return t[:100]


def _parse_known_ats(url: str) -> dict[str, Any] | None:
    try:
        u = urlparse(url if "://" in url else f"https://{url}")
    except Exception:
        return None
    host = (u.hostname or "").lower()
    path = (u.path or "").rstrip("/")

    m = None
    if re.search(r"(?:job-)?boards\.greenhouse\.io$", host):
        m = re.match(r"^/([a-zA-Z0-9_-]+)", path)
        if m:
            slug = m.group(1)
            return {
                "sources": [
                    {
                        "company": _humanize(slug),
                        "provider": "greenhouse",
                        "board": slug,
                    }
                ],
                "note": f"Detected Greenhouse board “{slug}”.",
                "method": "parsed",
            }
    if "greenhouse" in host:
        m = re.search(r"/v1/boards/([a-zA-Z0-9_-]+)", path)
        if m:
            slug = m.group(1)
            return {
                "sources": [
                    {
                        "company": _humanize(slug),
                        "provider": "greenhouse",
                        "board": slug,
                    }
                ],
                "note": f"Detected Greenhouse board “{slug}”.",
                "method": "parsed",
            }
    if re.search(r"jobs\.lever\.co$", host) or (
        "lever" in host and "/postings/" in path
    ):
        m = re.match(r"^/([a-zA-Z0-9_-]+)", path) or re.search(
            r"/postings/([a-zA-Z0-9_-]+)", path
        )
        if m:
            slug = m.group(1)
            return {
                "sources": [
                    {
                        "company": _humanize(slug),
                        "provider": "lever",
                        "board": slug,
                    }
                ],
                "note": f"Detected Lever board “{slug}”.",
                "method": "parsed",
            }
    if re.search(r"jobs\.ashbyhq\.com$", host) or (
        "ashby" in host and "/job-board/" in path
    ):
        m = re.match(r"^/([a-zA-Z0-9_-]+)", path) or re.search(
            r"/job-board/([a-zA-Z0-9_-]+)", path
        )
        if m:
            slug = m.group(1)
            return {
                "sources": [
                    {
                        "company": _humanize(slug),
                        "provider": "ashby",
                        "board": slug,
                    }
                ],
                "note": f"Detected Ashby board “{slug}”.",
                "method": "parsed",
            }
    return None


def _humanize(slug: str) -> str:
    known = {
        "accenturefederalservices": "Accenture Federal Services",
        "scaleai": "Scale AI",
        "perplexity-ai": "Perplexity",
        "huggingface": "Hugging Face",
    }
    if slug.lower() in known:
        return known[slug.lower()]
    return re.sub(r"[-_]+", " ", slug).strip().title()


def _normalize_sources(rows: list[Any], limit: int = 3) -> list[dict[str, str]]:
    out: list[dict[str, str]] = []
    seen: set[tuple[str, str]] = set()
    for row in rows:
        if not isinstance(row, dict):
            continue
        provider = str(row.get("provider") or "").strip().lower()
        if provider not in {"greenhouse", "lever", "ashby"}:
            continue
        board = _clean_board(str(row.get("board") or ""))
        company = str(row.get("company") or board).strip()[:120]
        if len(board) < 1 or not company:
            continue
        key = (provider, board.lower())
        if key in seen:
            continue
        seen.add(key)
        out.append({"company": company, "provider": provider, "board": board})
        if len(out) >= limit:
            break
    return out


async def resolve_source(data: dict[str, Any]) -> dict[str, Any]:
    raw_url = str(data.get("url") or "").strip()
    if not raw_url:
        return {
            "sources": [],
            "note": "Paste a careers or job URL.",
            "method": "error",
        }
    url = raw_url if "://" in raw_url else f"https://{raw_url}"

    parsed = _parse_known_ats(url)
    if parsed:
        return parsed

    use_ai = bool(data.get("useAi", True))
    title = str(data.get("title") or "")[:200]
    if use_ai:
        try:
            result = await llm_json(
                SYSTEM,
                {
                    "url": url[:2000],
                    "titleHint": title,
                    "isAggregator": bool(AGGREGATOR_HOSTS.search(url)),
                },
                provider=data.get("provider"),
                api_key=data.get("apiKey"),
                model=data.get("model"),
            )
            if isinstance(result, dict):
                sources = _normalize_sources(result.get("sources") or [], 3)
                if sources:
                    note = str(result.get("note") or "").strip()[:400]
                    method = str(result.get("method") or "mapped")
                    if AGGREGATOR_HOSTS.search(url) and not note:
                        note = (
                            "Job boards like LinkedIn/Indeed/Jobright aren’t direct "
                            "ATS feeds — mapped to crawlable employer boards."
                        )
                    return {
                        "sources": sources,
                        "note": note
                        or f"Resolved {urlparse(url).hostname} to crawlable boards.",
                        "method": method,
                    }
        except Exception:
            pass

    # Heuristic fallbacks for aggregators / unknown careers pages.
    if AGGREGATOR_HOSTS.search(url):
        return {
            "sources": FALLBACK_BY_HINT[:3],
            "note": (
                "Couldn’t map that aggregator URL directly — added crawlable "
                "employer boards instead. Generate more from Settings anytime."
            ),
            "method": "suggested",
        }

    host = (urlparse(url).hostname or "employer").replace("www.", "")
    company = host.split(".")[0].replace("-", " ").title()
    # Guess a greenhouse board from hostname (best-effort).
    guess = re.sub(r"[^a-zA-Z0-9_-]", "", host.split(".")[0])[:100]
    if guess:
        return {
            "sources": [
                {
                    "company": company,
                    "provider": "greenhouse",
                    "board": guess,
                }
            ],
            "note": (
                f"Guessed Greenhouse board “{guess}” from the site. "
                "If scans fail, Generate 10 with AI or paste a Greenhouse/Lever/Ashby board URL."
            ),
            "method": "suggested",
        }
    return {
        "sources": FALLBACK_BY_HINT[:2],
        "note": "Couldn’t parse that URL — added fallback employer boards.",
        "method": "suggested",
    }
