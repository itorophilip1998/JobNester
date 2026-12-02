from fastapi import HTTPException

from app.config import llm_configured
from app.services.gemini import gemini_json
from app.services.text import normalized


def rule_fit(cv_text: str, job: dict) -> dict:
    text = normalized(
        f"{job.get('title', '')} {job.get('description', '')} {' '.join(job.get('technologies') or [])}"
    )
    cv = normalized(cv_text)
    tokens = [t for t in text.split() if len(t) > 3]
    hits = list(dict.fromkeys(t for t in tokens if t in cv))[:12]
    score = min(100, int(len(hits) * 8))
    return {
        "score": score,
        "reasons": [f" overlapping terms: {', '.join(hits[:6])}."] if hits else ["Limited keyword overlap with the Master CV."],
        "gaps": [],
        "strengths": hits[:5],
        "method": "rule",
    }


async def job_fit(
    cv_text: str,
    job: dict,
    use_ai: bool = True,
    api_key: str | None = None,
    model: str | None = None,
    provider: str | None = None,
) -> dict:
    base = rule_fit(cv_text, job)
    if not use_ai or not llm_configured(provider, api_key, model):
        return base
    try:
        result = await gemini_json(
            (
                "Score CV–job fit 0–100. Return JSON "
                "{score:number, reasons:string[], gaps:string[], strengths:string[]}. "
                "Be honest; never invent CV experience. Prefer concrete skill and domain overlap."
            ),
            {
                "cvText": cv_text[:30000],
                "job": {
                    "title": job.get("title"),
                    "company": job.get("company"),
                    "description": (job.get("description") or "")[:12000],
                    "technologies": (job.get("technologies") or [])[:40],
                },
            },
            api_key=api_key,
            model=model,
            provider=provider,
        )
        score = result.get("score")
        try:
            score_n = max(0, min(100, int(float(score))))
        except (TypeError, ValueError):
            score_n = base["score"]
        return {
            "score": score_n,
            "reasons": [str(r)[:300] for r in (result.get("reasons") or []) if str(r).strip()][:8]
            or base["reasons"],
            "gaps": [str(r)[:200] for r in (result.get("gaps") or []) if str(r).strip()][:8],
            "strengths": [str(r)[:200] for r in (result.get("strengths") or []) if str(r).strip()][
                :8
            ],
            "method": "ai",
        }
    except HTTPException:
        return base
