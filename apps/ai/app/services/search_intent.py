from fastapi import HTTPException

from app.config import llm_configured
from app.services.gemini import gemini_json

WORKPLACES = {"remote", "hybrid", "onsite"}


def rule_search_intent(prompt: str, title: str, workplace: str) -> dict:
    lower = (prompt or "").lower()
    wp = workplace if workplace in WORKPLACES else "remote"
    if "hybrid" in lower:
        wp = "hybrid"
    elif "onsite" in lower or "on-site" in lower or "in office" in lower:
        wp = "onsite"
    elif "remote" in lower:
        wp = "remote"
    next_title = title or "Full Stack Engineer"
    for marker in ("title:", "role:", "job:"):
        if marker in lower:
            part = prompt.split(marker, 1)[1].strip().split("\n")[0][:200]
            if part:
                next_title = part
                break
    keywords = [
        token.strip(".,")
        for token in (prompt or "").replace(",", " ").split()
        if len(token.strip(".,")) > 3
    ][:20]
    return {
        "title": next_title[:200],
        "workplace": wp,
        "keywords": keywords,
        "method": "rule",
    }


async def search_intent(
    prompt: str,
    title: str = "Full Stack Engineer",
    workplace: str = "remote",
    use_ai: bool = True,
    api_key: str | None = None,
    model: str | None = None,
    provider: str | None = None,
) -> dict:
    base = rule_search_intent(prompt, title, workplace)
    if (
        not use_ai
        or not llm_configured(provider, api_key, model)
        or not (prompt or "").strip()
    ):
        return base
    try:
        result = await gemini_json(
            (
                "Parse a job search request. Return JSON "
                "{title:string, workplace:'remote'|'hybrid'|'onsite', keywords:string[]}. "
                "Prefer the user's stated title and workplace. Never invent employer or resume facts."
            ),
            {
                "prompt": prompt[:4000],
                "defaultTitle": title,
                "defaultWorkplace": workplace,
            },
            api_key=api_key,
            model=model,
            provider=provider,
        )
        wp = str(result.get("workplace") or base["workplace"]).lower()
        if wp not in WORKPLACES:
            wp = base["workplace"]
        next_title = str(result.get("title") or base["title"]).strip()[:200]
        keywords = [
            str(k)[:40] for k in (result.get("keywords") or []) if str(k).strip()
        ][:20]
        return {
            "title": next_title or base["title"],
            "workplace": wp,
            "keywords": keywords or base["keywords"],
            "method": "ai",
        }
    except HTTPException:
        return base
