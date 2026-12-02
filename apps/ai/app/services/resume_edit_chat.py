"""Chat-driven edits for an existing structured resume draft."""
from __future__ import annotations

from typing import Any

from fastapi import HTTPException

from app.services.llm import llm_json
from app.services.resume_enrich import _normalize_doc, plain_text_of


SYSTEM = """You edit an existing tailored resume from a user instruction.
Hard rules:
- Keep structure, employers, titles, dates, schools, and credentials unless the user explicitly asks to change them.
- Do NOT invent employers, jobs, degrees, or credentials.
- Apply only the requested edit (tone, emphasis, keywords, shorten/expand bullets, rewrite summary, etc.).
- Preserve section order and overall length unless asked otherwise.
- Return ONLY JSON:
  {"reply": string, "title": string, "sections":[{"id":string,"heading":string,"lines":[[{"text":string,"bold":boolean}]]}], "method":"ai-edited"}
- Keep existing bold=true runs when still relevant; set bold=true for terms the user asks to emphasize.
"""


async def edit_resume_chat(data: dict[str, Any]) -> dict[str, Any]:
    source = _normalize_doc(data.get("resume") or {})
    if not source["sections"]:
        raise HTTPException(422, "No resume draft to edit.")
    message = str(data.get("message") or "").strip()
    if len(message) < 2:
        raise HTTPException(422, "Enter an edit instruction.")
    jd = str(data.get("jdText") or "").strip()[:20000]
    use_ai = bool(data.get("useAi", True))

    if use_ai:
        try:
            parsed = await llm_json(
                SYSTEM,
                {
                    "resume": source,
                    "instruction": message[:4000],
                    "jobDescription": jd,
                },
                provider=data.get("provider"),
                api_key=data.get("apiKey"),
                model=data.get("model"),
            )
            enriched = _normalize_doc(parsed)
            source_lines = sum(len(s.get("lines") or []) for s in source["sections"])
            enriched_lines = sum(
                len(s.get("lines") or []) for s in enriched["sections"]
            )
            if (
                enriched["sections"]
                and enriched_lines >= max(2, int(source_lines * 0.4))
                and "imported master resume file"
                not in plain_text_of(enriched).lower()
            ):
                reply = str(parsed.get("reply") or "Updated the resume.").strip()[
                    :500
                ]
                return {
                    **enriched,
                    "reply": reply or "Updated the resume.",
                    "method": "ai-edited",
                }
        except HTTPException:
            pass

    # Deterministic fallback: append a note line into summary/body.
    out = _normalize_doc(source)
    target = None
    for section in out["sections"]:
        if "summary" in str(section.get("heading") or "").lower():
            target = section
            break
    if not target and out["sections"]:
        target = out["sections"][0]
    if target is not None:
        target["lines"] = list(target.get("lines") or [])
        target["lines"].append(
            [{"text": f"Edit requested: {message[:240]}", "bold": False}]
        )
    return {
        **out,
        "reply": "AI edit unavailable right now — noted your request on the draft. Try again or edit manually.",
        "method": "rule-edited",
    }
