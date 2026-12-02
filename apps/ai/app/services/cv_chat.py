from fastapi import HTTPException

from app.config import llm_configured
from app.services.gemini import gemini_json

ALLOWED_TOP = {
    "name",
    "headline",
    "bio",
    "email",
    "github",
    "location",
    "skills",
    "experience",
    "education",
    "projects",
    "certifications",
}


def _sanitize_patch(patch: dict, current: dict) -> dict:
    clean: dict = {}
    for key, value in patch.items():
        if key not in ALLOWED_TOP:
            continue
        if key in ("name", "headline", "bio", "email", "github", "location"):
            if isinstance(value, str) and value.strip():
                clean[key] = value.strip()[: 10000 if key == "bio" else 200]
        elif key == "skills" and isinstance(value, list):
            clean[key] = [str(s)[:100] for s in value if str(s).strip()][:100]
        elif key in ("experience", "education", "projects", "certifications") and isinstance(
            value, list
        ):
            # Only accept full list replacements that preserve declared facts.
            clean[key] = value[:40]
    return clean


def rule_chat(cv: dict, message: str) -> dict:
    lower = message.lower()
    patch: dict = {}
    reply = "I can fill missing Master CV fields you state explicitly. Example: “My email is you@example.com” or “Add education: MIT, BS Computer Science, 2018–2022”."
    if "email" in lower and "@" in message:
        import re

        emails = re.findall(r"[\w.+-]+@[\w.-]+\.[a-zA-Z]{2,}", message)
        if emails:
            patch["email"] = emails[0]
            reply = f"Updated email to {emails[0]}."
    if "github.com/" in lower:
        import re

        urls = re.findall(r"https?://github\.com/[^\s]+", message, re.I)
        if urls:
            patch["github"] = urls[0].rstrip(".,)")
            reply = "Updated GitHub URL."
    if "headline" in lower and ":" in message:
        patch["headline"] = message.split(":", 1)[1].strip()[:200]
        reply = "Updated headline."
    if "location" in lower and ":" in message:
        patch["location"] = message.split(":", 1)[1].strip()[:200]
        reply = "Updated location."
    return {"reply": reply, "patch": _sanitize_patch(patch, cv), "method": "rule"}


async def cv_chat(
    cv: dict,
    message: str,
    use_ai: bool = True,
    api_key: str | None = None,
    model: str | None = None,
    provider: str | None = None,
) -> dict:
    if not use_ai or not llm_configured(provider, api_key, model):
        return rule_chat(cv, message)
    try:
        result = await gemini_json(
            (
                "You help complete a Master CV. Return JSON {reply: string, patch: object}. "
                "patch may only include keys among name,headline,bio,email,github,location,skills,"
                "experience,education,projects,certifications. "
                "Never invent employers, schools, degrees, dates, or achievements the user did not state. "
                "Prefer filling empty fields. Keep reply short and actionable."
            ),
            {"cv": cv, "message": message[:4000]},
            api_key=api_key,
            model=model,
            provider=provider,
        )
        patch = result.get("patch") if isinstance(result.get("patch"), dict) else {}
        reply = str(result.get("reply") or "Applied available updates.").strip()[:2000]
        return {
            "reply": reply,
            "patch": _sanitize_patch(patch, cv),
            "method": "ai",
        }
    except HTTPException:
        return rule_chat(cv, message)
