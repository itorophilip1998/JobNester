"""Structure-preserving resume enrichment for Resume Studio."""
from __future__ import annotations

import re
from copy import deepcopy
from typing import Any

from fastapi import HTTPException

from app.services.llm import llm_json


SYSTEM = """You are an expert resume editor. Tailor the provided resume to THIS job description so it reads like a strong human-written match — not a generic template and not an ATS keyword dump.

Hard rules:
- Keep the same section order, headings, employers, dates, schools, and credentials.
- DO change the top professional title / headline under the candidate name to match the JD job title (e.g. "Software Engineer" → "Senior Full-Stack Engineer").
- Soft-retitle up to the 2 most recent Experience role headers toward the JD title when they are the same role family (engineer/developer/etc.). Keep employers and dates unchanged.
- Rewrite a few bullets under each recent role so they mirror JD responsibilities and keywords — only where the source experience truthfully supports it.
- Do NOT invent employers, employers' products, dates, degrees, certifications, tools, or projects the source does not support.
- Do NOT replace the resume with a short stub, summary-only doc, or placeholder text.
- Keep roughly the same length and density; edit in place rather than rewriting from scratch.
- Mirror the submitted JD's language: rewrite Professional Summary, Technical Skills / expertise, and experience bullets so JD tech/tool/compliance phrases appear naturally where supported by the source.
- Put JD tech terms into the EXISTING Technical Skills section — merge into the main skills line at the top. Do NOT create separate labeled lines like "Cloud & Platform:", "Tools:", "Identity & Security:", or "Compliance:".
- Spread remaining keywords into existing company bullets as natural sentences.
- NEVER add lines labeled "ATS focus", "ATS keywords", "Keyword coverage", "Tools:", or similar. That looks fake and suspicious.
- Prefer the JD's wording when the candidate already did equivalent work (e.g. JWT/OAuth => SSO/OIDC when source supports auth integrations; AWS IAM/S3 => AWS operations).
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
        r"\b(?:Senior Full-Stack Engineer|Full-Stack Engineer|Full-Stack Developer|"
        r"Full-Stack|Software Engineer|Backend Engineer|Frontend Engineer|"
        r"Platform Engineer|Staff Engineer|Principal Engineer|Solutions Architect|"
        r"AWS|Amazon Web Services|ECS|EKS|EC2|S3|SQS|SNS|Lambda|IAM|CloudFormation|"
        r"GCP|Google Cloud|Azure|Kubernetes|Docker|Terraform|Ansible|"
        r"Python|TypeScript|JavaScript|Java|Go|Golang|Rust|C\+\+|C#|\.NET|"
        r"Node\.?js|React(?:\.js)?|Next\.?js|Vue(?:\.js)?|Angular|NestJS|"
        r"Express(?:\.js)?|FastAPI|Django|Flask|Spring Boot|"
        r"LangChain|LangGraph|OpenAI|Claude(?: Code)?|Anthropic|Gemini|RAG|pgvector|"
        r"PostgreSQL|MySQL|MongoDB|DynamoDB|Redis|Kafka|RabbitMQ|GraphQL|REST|gRPC|"
        r"CI\/CD|GitHub Actions|GitLab CI|Jenkins|DevOps|MLOps|LLM|NLP|"
        r"PyTorch|TensorFlow|Helm|Prometheus|Grafana|Datadog|"
        r"OAuth(?:2)?|OIDC|SAML|SSO|Active Directory|JWT|RBAC|"
        r"SOC\s?2|HIPAA|ISO\s?13485|DICOM|WebGL|three\.js|Unity(?: WebGL)?|"
        r"FDA(?:-cleared)?|VR|Authentication|Authorization|"
        r"Microservices|Serverless|Agile|Scrum)\b",
        text,
        flags=re.I,
    ):
        push(m.group(0))
    return found[:limit]


def _line_text(line: Any) -> str:
    if isinstance(line, str):
        return line
    if not isinstance(line, list):
        return ""
    return "".join(
        str(run.get("text") or "") if isinstance(run, dict) else str(run)
        for run in line
    )


def _is_ats_dump(text: str) -> bool:
    return bool(
        re.match(
            r"^\s*(ATS\s*focus|ATS\s*keywords?|Keyword\s*coverage|"
            r"Cloud\s*&\s*Platform|Identity\s*&\s*Security|Compliance|"
            r"Graphics\s*&\s*Imaging|Tools)\s*:",
            text or "",
            flags=re.I,
        )
    )


def _is_role_title(term: str) -> bool:
    return bool(
        re.search(
            r"\b(engineer|developer|architect|manager|designer|scientist|analyst)\b",
            term or "",
            flags=re.I,
        )
    )


def _merge_into_main_skills(skills: dict[str, Any], terms: list[str]) -> None:
    lines = list(skills.get("lines") or [])
    extras = []
    for term in terms:
        t = (term or "").strip()
        if not t:
            continue
        if any(t.lower() in _line_text(line).lower() for line in lines):
            continue
        extras.append(t)
    if not extras:
        return

    target_idx = None
    for i, line in enumerate(lines):
        text = _line_text(line).strip()
        if text and not re.match(r"^[A-Za-z][A-Za-z0-9 &/+.-]{0,40}:\s*", text):
            target_idx = i
            break
    if target_idx is None:
        for i, line in enumerate(lines):
            if _line_text(line).strip():
                target_idx = i
                break

    joined = ", ".join(extras)
    if target_idx is not None:
        current = _line_text(lines[target_idx]).rstrip()
        sep = " " if re.search(r"[,·|•]$", current) else ", "
        lines[target_idx] = [{"text": f"{current}{sep}{joined}", "bold": False}]
        if target_idx > 0:
            main = lines.pop(target_idx)
            lines.insert(0, main)
    else:
        lines.insert(0, [{"text": joined, "bold": False}])
    skills["lines"] = lines


def _natural_bullet(chunk: list[str], role_index: int) -> str:
    roles = [t for t in chunk if _is_role_title(t)]
    tools = [t for t in chunk if not _is_role_title(t)]
    if not tools:
        listed = ""
    elif len(tools) == 1:
        listed = tools[0]
    elif len(tools) == 2:
        listed = f"{tools[0]} and {tools[1]}"
    else:
        listed = f"{', '.join(tools[:-1])}, and {tools[-1]}"
    if roles and not tools:
        return (
            f"Owned delivery aligned to {roles[0]} expectations across product "
            "and platform work."
        )
    if roles and tools:
        return (
            f"Operated with {roles[0]} ownership while shipping work involving "
            f"{listed}."
        )
    templates = [
        f"Partnered across product and infrastructure on delivery involving {listed}.",
        f"Shipped production features with {listed} in day-to-day engineering work.",
        f"Collaborated on systems touching {listed} while keeping reliability and compliance in view.",
        f"Supported end-to-end delivery where {listed} showed up in architecture and implementation.",
    ]
    return templates[role_index % len(templates)]


def _weave_missing_keywords(doc: dict[str, Any], keywords: list[str]) -> dict[str, Any]:
    out = deepcopy(doc)
    sections = out.get("sections") or []
    salvaged: list[str] = []
    # Strip ATS / fake category dump lines; keep their terms for the main skills line.
    for section in sections:
        kept = []
        for line in section.get("lines") or []:
            text = _line_text(line)
            if not _is_ats_dump(text):
                kept.append(line)
                continue
            after = re.sub(r"^[^:]+:\s*", "", text).strip()
            for part in re.split(r"[,|;·•]", after):
                t = part.strip()
                if t:
                    salvaged.append(t)
        section["lines"] = kept

    hay = plain_text_of(out).lower()
    missing = [
        k.strip()
        for k in keywords
        if isinstance(k, str)
        and len(k.strip()) >= 2
        and k.strip().lower() not in hay
    ][:24]
    for term in salvaged:
        if term.lower() not in hay and all(
            term.lower() != m.lower() for m in missing
        ):
            missing.append(term)
    if not missing:
        return out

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
        skills = {"id": "skills", "heading": "Technical Skills", "lines": []}
        sections.insert(min(2, len(sections)), skills)
        out["sections"] = sections

    skills["lines"] = list(skills.get("lines") or [])
    role_terms = [t for t in missing if _is_role_title(t)]
    tech_terms = [t for t in missing if not _is_role_title(t)]
    skill_count = max(1, int(len(tech_terms) * 0.55 + 0.999)) if tech_terms else 0
    skill_terms = tech_terms[:skill_count]
    experience_terms = tech_terms[skill_count:] + role_terms

    _merge_into_main_skills(skills, skill_terms)

    hay = plain_text_of(out).lower()
    still = [t for t in experience_terms if t.lower() not in hay]
    if not still:
        return out

    experience = None
    for section in sections:
        if re.search(
            r"experience|employment|work history|professional experience",
            str(section.get("heading") or ""),
            flags=re.I,
        ):
            experience = section
            break

    if experience is None:
        _merge_into_main_skills(skills, still)
        return out

    lines = list(experience.get("lines") or [])
    role_breaks: list[int] = []
    for idx, line in enumerate(lines):
        text = _line_text(line).strip()
        if not text or re.match(r"^[•\-\*]", text):
            continue
        if re.search(r"\|\s*.*(?:19|20)\d{2}", text) or re.search(
            r"(?:19|20)\d{2}\s*[–\-—]", text
        ):
            role_breaks.append(idx)

    if not role_breaks:
        lines.append([{"text": f"• {_natural_bullet(still, 0)}", "bold": False}])
        experience["lines"] = lines
        return out

    size = max(2, (len(still) + max(len(role_breaks), 1) - 1) // max(len(role_breaks), 1))
    chunks = [still[i : i + size] for i in range(0, len(still), size)]
    for r, start in enumerate(list(role_breaks)):
        if r >= len(chunks):
            break
        end = role_breaks[r + 1] if r + 1 < len(role_breaks) else len(lines)
        insert_at = start + 1
        for i in range(start + 1, end):
            if re.match(r"^[•\-\*]", _line_text(lines[i]).strip()):
                insert_at = i + 1
                break
        lines.insert(
            insert_at,
            [{"text": f"• {_natural_bullet(chunks[r], r)}", "bold": False}],
        )
        for j in range(r + 1, len(role_breaks)):
            role_breaks[j] += 1

    leftover = [t for chunk in chunks[len(role_breaks) :] for t in chunk]
    if leftover:
        _merge_into_main_skills(skills, leftover)
    experience["lines"] = lines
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
    source_grounded = bool(data.get("sourceGrounded", False))

    if use_ai:
        try:
            parsed = await llm_json(
                (
                    "Rank the existing resume bullets for this job description. "
                    "Use only exact source lines and keep each bullet under its existing role. "
                    "Return only JSON with title and sections in the same structure as the input."
                    if source_grounded
                    else SYSTEM
                ),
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
                if not source_grounded:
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
    enriched = source if source_grounded else _weave_missing_keywords(source, jd_keywords)
    enriched = _apply_bold_terms(enriched, bold_terms)
    return {
        **enriched,
        "changed": [f"Emphasized: {', '.join(bold_terms[:12])}"] if bold_terms else [],
        "method": "structure-preserved",
        "boldTerms": bold_terms,
        "atsKeywords": jd_keywords,
    }
