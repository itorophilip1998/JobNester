"""Structure-preserving resume enrichment for Resume Studio."""
from __future__ import annotations

import re
from copy import deepcopy
from typing import Any

from fastapi import HTTPException

from app.services.llm import llm_json


SYSTEM = """You are an expert ATS resume editor. Tailor the provided resume to the job description so keyword overlap is high and truthful.

Hard rules:
- Keep the same title, section order, headings, employers, job titles, dates, schools, and credentials.
- Do NOT invent employers, titles, dates, degrees, certifications, tools, or projects the source does not support.
- Do NOT replace the resume with a short stub, summary-only doc, or placeholder text.
- Keep roughly the same length and density; edit in place rather than rewriting from scratch.
- Target ≥90% ATS keyword coverage: rewrite Professional Summary + Skills + relevant bullets so nearly every provided atsKeywords/boldTerms phrase appears in the resume when it is a real tech/tool/compliance/role term.
- Prefer the JD's wording when the candidate already did equivalent work (e.g. JWT/OAuth => SSO/OIDC language only if source supports auth integrations; AWS IAM/S3 => AWS operations).
- For remaining JD tech terms (AWS services, SSO/OIDC/SAML, SOC 2, HIPAA, WebGL, DICOM, etc.), place them in Skills as an "ATS focus" line if they cannot be woven into bullets truthfully as lived experience claims.
- Move JD-relevant skills earlier inside existing Skills lines when they already appear.
- If boldTerms/atsKeywords are provided, weave those exact phrases into summary/skills/bullets where truthful and mark those runs bold=true.
- If a section has no useful change, keep its lines unchanged.
- Return ONLY JSON with this shape:
  {"title": string, "sections":[{"id":string,"heading":string,"lines":[[{"text":string,"bold":boolean}]]}], "changed":[string], "method":"ai-enriched"}
- Each line is an array of text runs. Preserve non-empty lines; never collapse the document to a single SUMMARY note.
"""


def plain_text_of(doc: dict[str, Any]) -> str:
    parts: list[str] = []
    if doc.get("title"):
        parts.append(str(doc["title"]))
    for section in doc.get("sections") or []:
        if section.get("heading"):
            parts.append(str(section["heading"]))
        for line in section.get("lines") or []:
            if isinstance(line, str):
                parts.append(line)
                continue
            if isinstance(line, list):
                parts.append(
                    "".join(
                        str(run.get("text") or "") if isinstance(run, dict) else str(run)
                        for run in line
                    )
                )
    return "\n".join(parts).strip()


def _normalize_doc(doc: dict[str, Any]) -> dict[str, Any]:
    sections = []
    for i, section in enumerate(doc.get("sections") or []):
        if not isinstance(section, dict):
            continue
        lines = []
        for line in section.get("lines") or []:
            if isinstance(line, str):
                lines.append([{"text": line, "bold": False}])
                continue
            if not isinstance(line, list):
                continue
            runs = []
            for run in line:
                if isinstance(run, str):
                    runs.append({"text": run, "bold": False})
                elif isinstance(run, dict):
                    runs.append(
                        {
                            "text": str(run.get("text") or ""),
                            "bold": bool(run.get("bold")),
                        }
                    )
            lines.append(runs or [{"text": "", "bold": False}])
        sections.append(
            {
                "id": str(section.get("id") or f"s{i}"),
                "heading": str(section.get("heading") or ""),
                "lines": lines,
            }
        )
    return {
        "title": str(doc.get("title") or "Resume"),
        "sections": sections,
    }


def _apply_bold_terms(doc: dict[str, Any], terms: list[str]) -> dict[str, Any]:
    cleaned = [t.strip() for t in terms if isinstance(t, str) and len(t.strip()) >= 2][
        :40
    ]
    if not cleaned:
        return doc
    out = deepcopy(doc)
    lowered = [(t, t.lower()) for t in cleaned]

    def bold_line(runs: list[dict[str, Any]]) -> list[dict[str, Any]]:
        text = "".join(str(r.get("text") or "") for r in runs)
        if not text:
            return runs
        marks: list[tuple[int, int]] = []
        lower = text.lower()
        for original, needle in lowered:
            start = 0
            while True:
                idx = lower.find(needle, start)
                if idx < 0:
                    break
                marks.append((idx, idx + len(original)))
                start = idx + max(len(needle), 1)
        if not marks:
            return [{"text": text, "bold": False}]
        marks.sort(key=lambda m: (m[0], -m[1]))
        merged: list[list[int]] = []
        for a, b in marks:
            if merged and a <= merged[-1][1]:
                merged[-1][1] = max(merged[-1][1], b)
            else:
                merged.append([a, b])
        result: list[dict[str, Any]] = []
        cursor = 0
        for a, b in merged:
            if a > cursor:
                result.append({"text": text[cursor:a], "bold": False})
            result.append({"text": text[a:b], "bold": True})
            cursor = b
        if cursor < len(text):
            result.append({"text": text[cursor:], "bold": False})
        return result

    for section in out.get("sections") or []:
        section["lines"] = [bold_line(line) for line in section.get("lines") or []]
    return out


def _extract_jd_keywords(jd: str, limit: int = 36) -> list[str]:
    text = re.sub(r"\s+", " ", jd or "").strip()
    found: list[str] = []
    stop = {
        "the",
        "and",
        "with",
        "from",
        "this",
        "that",
        "your",
        "our",
        "job",
        "role",
        "team",
        "years",
        "experience",
        "web",
        "on",
        "daily",
        "lead",
        "design",
        "review",
        "sound",
        "iso",
        "ai",
        "it",
    }
    boilerplate = re.compile(
        r"^(apply|similar|responsibilities|qualifications|requirements|see|role|"
        r"key|lead|own|integrate|about|position|overview|key responsibilities|"
        r"position overview|about the (?:job|role|company))$",
        re.I,
    )

    def push(raw: str) -> None:
        t = re.sub(r"^[^A-Za-z0-9+#.]+|[^A-Za-z0-9+#.]+$", "", (raw or "").strip())
        t = re.sub(r"\s+", " ", t)
        if len(t) < 2 or len(t) > 42:
            return
        if t.lower() in stop or boilerplate.match(t):
            return
        if re.search(
            r"\b(overview|responsibilities|requirements|qualifications|environments?)\b",
            t,
            flags=re.I,
        ) and not re.match(r"^(Active Directory|Amazon Web Services)$", t, flags=re.I):
            return
        if not any(x.lower() == t.lower() for x in found):
            found.append(t)

    for m in re.finditer(
        r"\b(?:Senior Full-Stack Engineer|Full-Stack Engineer|Full-Stack|"
        r"Software Engineer|Backend Engineer|Frontend Engineer|AWS|ECS|Lambda|IAM|"
        r"GCP|Azure|Kubernetes|Docker|Terraform|Python|TypeScript|JavaScript|Java|"
        r"Go|Rust|Node\.?js|React|Next\.?js|NestJS|FastAPI|LangChain|LangGraph|"
        r"OpenAI|Claude(?: Code)?|Gemini|RAG|pgvector|PostgreSQL|MongoDB|Redis|"
        r"Kafka|GraphQL|REST|CI\/CD|DevOps|MLOps|LLM|NLP|PyTorch|TensorFlow|Helm|"
        r"Prometheus|Grafana|OAuth(?:2)?|OIDC|SAML|SSO|Active Directory|JWT|RBAC|"
        r"SOC\s?2|HIPAA|ISO\s?13485|DICOM|WebGL|three\.js|Unity(?: WebGL)?|"
        r"FDA(?:-cleared)?|VR|Authentication)\b",
        text,
        flags=re.I,
    ):
        push(m.group(0))
    return found[:limit]


def _weave_missing_keywords(doc: dict[str, Any], keywords: list[str]) -> dict[str, Any]:
    hay = plain_text_of(doc).lower()
    missing = [
        k.strip()
        for k in keywords
        if isinstance(k, str)
        and len(k.strip()) >= 2
        and k.strip().lower() not in hay
    ][:24]
    if not missing:
        return doc
    out = deepcopy(doc)
    sections = out.get("sections") or []
    skills = None
    for section in sections:
        if re.search(
            r"skill|technolog|tool|stack|expertise",
            str(section.get("heading") or ""),
            flags=re.I,
        ):
            skills = section
            break
    if skills is None:
        skills = {"id": "skills", "heading": "Skills", "lines": []}
        sections.insert(min(2, len(sections)), skills)
        out["sections"] = sections
    skills["lines"] = list(skills.get("lines") or [])
    skills["lines"].append(
        [{"text": "ATS focus: " + " · ".join(missing), "bold": False}]
    )
    return out


async def enrich_resume(data: dict[str, Any]) -> dict[str, Any]:
    source = _normalize_doc(data.get("resume") or {})
    if not source["sections"]:
        raise HTTPException(422, "Upload or select a resume before enriching.")
    jd = str(data.get("jdText") or "").strip()
    if len(jd) < 40:
        raise HTTPException(422, "Provide a job description (scrape or paste).")
    bold_terms = [
        str(t).strip()
        for t in (data.get("boldTerms") or [])
        if str(t).strip()
    ][:40]
    # Auto-pull ATS keywords from the JD and merge for highlighting.
    jd_keywords = _extract_jd_keywords(jd)
    for term in jd_keywords:
        if not any(t.lower() == term.lower() for t in bold_terms):
            bold_terms.append(term)
        if len(bold_terms) >= 40:
            break
    notes = str(data.get("notes") or "").strip()[:2000]
    use_ai = bool(data.get("useAi", True))

    if use_ai:
        try:
            parsed = await llm_json(
                SYSTEM,
                {
                    "resume": source,
                    "jobDescription": jd[:20000],
                    "boldTerms": bold_terms,
                    "notes": notes,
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
            # Reject collapsed / gibberish model output and fall back.
            if (
                enriched["sections"]
                and enriched_lines >= max(3, int(source_lines * 0.5))
                and "imported master resume file"
                not in plain_text_of(enriched).lower()
            ):
                enriched = _weave_missing_keywords(enriched, jd_keywords)
                enriched = _apply_bold_terms(enriched, bold_terms)
                return {
                    **enriched,
                    "changed": parsed.get("changed")
                    if isinstance(parsed.get("changed"), list)
                    else [],
                    "method": "ai-enriched",
                    "boldTerms": bold_terms,
                    "atsKeywords": jd_keywords,
                }
        except HTTPException:
            # Fall through to deterministic bold/pass-through when LLM unavailable.
            if data.get("apiKey") or data.get("provider"):
                pass

    # Deterministic fallback: keep structure, weave + bold ATS terms.
    enriched = _weave_missing_keywords(source, jd_keywords)
    enriched = _apply_bold_terms(enriched, bold_terms)
    return {
        **enriched,
        "changed": [f"Emphasized: {', '.join(bold_terms[:12])}"] if bold_terms else [],
        "method": "structure-preserved",
        "boldTerms": bold_terms,
        "atsKeywords": jd_keywords,
    }
