"""Suggest employer ATS boards (Greenhouse / Lever / Ashby) for discovery."""
from __future__ import annotations

from typing import Any

from app.services.llm import llm_json

SYSTEM = """You suggest real employer job boards that publish openings on Greenhouse, Lever, or Ashby.

Return ONLY JSON:
{"sources":[{"company":string,"provider":"greenhouse"|"lever"|"ashby","board":string,"url":string}]}

Hard rules:
- provider MUST be one of greenhouse, lever, ashby.
- board MUST be the public ATS board slug (letters, numbers, _ or - only) — not a full URL.
- Prefer companies that actually use that ATS in public careers pages.
- Do NOT repeat any company/board in the exclude list.
- Match the user's target role / industry when provided (e.g. full-stack, AI, cloud, fintech).
- Suggest diverse employers (startup + mid/large tech), not only FAANG.
- url is optional but when present should be the public careers/board URL.
- Return exactly the requested count when possible (fallback to fewer if unsure).
"""

# Deterministic extras when AI is unavailable.
FALLBACK: list[dict[str, str]] = [
    {"company": "Datadog", "provider": "greenhouse", "board": "datadog"},
    {"company": "Figma", "provider": "greenhouse", "board": "figma"},
    {"company": "GitLab", "provider": "greenhouse", "board": "gitlab"},
    {"company": "Plaid", "provider": "greenhouse", "board": "plaid"},
    {"company": "OpenAI", "provider": "ashby", "board": "openai"},
    {"company": "Ramp", "provider": "ashby", "board": "ramp"},
    {"company": "Retool", "provider": "ashby", "board": "retool"},
    {"company": "Cursor", "provider": "ashby", "board": "cursor"},
    {"company": "Spotify", "provider": "lever", "board": "spotify"},
    {"company": "Netflix", "provider": "lever", "board": "netflix"},
    {"company": "Atlassian", "provider": "lever", "board": "atlassian"},
    {"company": "Lyft", "provider": "lever", "board": "lyft"},
    {"company": "HashiCorp", "provider": "greenhouse", "board": "hashicorp"},
    {"company": "MongoDB", "provider": "greenhouse", "board": "mongodb"},
    {"company": "Twilio", "provider": "greenhouse", "board": "twilio"},
    {"company": "Coinbase", "provider": "greenhouse", "board": "coinbase"},
    {"company": "Airtable", "provider": "ashby", "board": "airtable"},
    {"company": "Mercury", "provider": "ashby", "board": "mercury"},
    {"company": "Snyk", "provider": "lever", "board": "snyk"},
    {"company": "Canva", "provider": "lever", "board": "canva"},
]


def _clean_board(raw: str) -> str:
    import re

    t = (raw or "").strip()
    # Allow pasting a URL into board by accident — take last path segment.
    if "://" in t or "/" in t:
        t = t.rstrip("/").split("/")[-1]
    t = re.sub(r"[^a-zA-Z0-9_-]", "", t)
    return t[:100]


def _normalize_sources(
    rows: list[Any], exclude: set[tuple[str, str]], limit: int
) -> list[dict[str, str]]:
    out: list[dict[str, str]] = []
    seen = set(exclude)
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
        item = {"company": company, "provider": provider, "board": board}
        url = str(row.get("url") or "").strip()
        if url.startswith("http"):
            item["url"] = url[:500]
        out.append(item)
        if len(out) >= limit:
            break
    return out


async def suggest_sources(data: dict[str, Any]) -> dict[str, Any]:
    limit = max(1, min(int(data.get("count") or 10), 20))
    exclude_raw = data.get("exclude") or []
    exclude: set[tuple[str, str]] = set()
    for row in exclude_raw:
        if isinstance(row, dict):
            p = str(row.get("provider") or "").lower()
            b = _clean_board(str(row.get("board") or "")).lower()
            if p and b:
                exclude.add((p, b))
        elif isinstance(row, str) and ":" in row:
            p, b = row.split(":", 1)
            exclude.add((p.lower(), _clean_board(b).lower()))

    use_ai = bool(data.get("useAi", True))
    if use_ai:
        try:
            parsed = await llm_json(
                SYSTEM,
                {
                    "count": limit,
                    "title": str(data.get("title") or "")[:200],
                    "prompt": str(data.get("prompt") or "")[:2000],
                    "exclude": [
                        {"provider": p, "board": b} for p, b in list(exclude)[:200]
                    ],
                },
                provider=data.get("provider"),
                api_key=data.get("apiKey"),
                model=data.get("model"),
            )
            rows = parsed.get("sources") if isinstance(parsed, dict) else None
            if isinstance(rows, list):
                cleaned = _normalize_sources(rows, exclude, limit)
                if cleaned:
                    return {"sources": cleaned, "method": "ai"}
        except Exception:
            pass

    cleaned = _normalize_sources(FALLBACK, exclude, limit)
    return {"sources": cleaned, "method": "curated-fallback"}
