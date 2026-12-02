"""Structure-preserving resume enrichment for Resume Studio."""
from __future__ import annotations

from copy import deepcopy
from typing import Any

from fastapi import HTTPException

from app.services.llm import llm_json


SYSTEM = """You are an expert resume editor. Tailor the provided resume to the job description.

Hard rules:
- Keep the same title, section order, headings, employers, job titles, dates, schools, and credentials.
- Do NOT invent employers, titles, dates, degrees, certifications, or projects.
- Do NOT replace the resume with a short stub, summary-only doc, or placeholder text.
- Keep roughly the same length and density; edit in place rather than rewriting from scratch.
- Prefer concrete, quantified, truthful rewrites of existing bullets that mirror JD language.
- Move JD-relevant skills earlier inside existing Skills lines when they already appear.
- If boldTerms are provided, include those exact phrases only where already true or clearly supported by the source; mark those runs bold=true.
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
    import re

    text = re.sub(r"\s+", " ", jd or "").strip()
    found: list[str] = []

    def push(raw: str) -> None:
        t = re.sub(r"^[^A-Za-z0-9+#.]+|[^A-Za-z0-9+#.]+$", "", (raw or "").strip())
        if len(t) < 2 or len(t) > 48:
            return
        if t.lower() in {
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
        }:
            return
        if not any(x.lower() == t.lower() for x in found):
            found.append(t)

    for m in re.finditer(
        r"\b(?:AWS|GCP|Azure|Kubernetes|Docker|Terraform|Python|TypeScript|"
        r"JavaScript|Java|Go|Rust|Node\.?js|React|Next\.?js|NestJS|FastAPI|"
        r"LangChain|LangGraph|OpenAI|Gemini|RAG|pgvector|PostgreSQL|MongoDB|"
        r"Redis|Kafka|GraphQL|REST|CI\/CD|DevOps|MLOps|LLM|NLP|PyTorch|"
        r"TensorFlow|Helm|Prometheus|Grafana|OAuth|JWT|RBAC)\b",
        text,
        flags=re.I,
    ):
        push(m.group(0))
    for m in re.finditer(r"\b([A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,3})\b", text):
        push(m.group(1))
    return found[:limit]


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

    # Deterministic fallback: keep structure, bold requested/ATS terms.
    enriched = _apply_bold_terms(source, bold_terms)
    return {
        **enriched,
        "changed": [f"Emphasized: {', '.join(bold_terms[:12])}"] if bold_terms else [],
        "method": "structure-preserved",
        "boldTerms": bold_terms,
        "atsKeywords": jd_keywords,
    }
