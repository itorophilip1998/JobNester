from fastapi import HTTPException

from app.schemas import GenerateRequest, ResumeResponse
from app.services.evidence import choose_evidence
from app.services.text import includes


async def generate_resume(data: GenerateRequest) -> ResumeResponse:
    profile, job, mode = data.profile, data.job, data.mode
    if not profile.confirmed or not profile.evidence:
        raise HTTPException(
            422,
            "Review and confirm your professional evidence before generating a CV",
        )
    ids = await choose_evidence(data)
    if ids is None:
        evidence = sorted(
            profile.evidence,
            key=lambda e: -sum(includes(e.text, k) for k in mode.keywords),
        )
    else:
        by_id = {e.id: e for e in profile.evidence}
        evidence = [by_id[i] for i in ids]
    skills = sorted(profile.skills, key=lambda s: -int(includes(job.description, s)))
    contact = " | ".join(
        filter(None, [profile.contactEmail, profile.phone, profile.country, profile.portfolioUrl])
    )
    lines = [
        profile.name,
        profile.headline,
        contact,
        "",
        "SKILLS",
        " • ".join(skills),
        "",
        "EXPERIENCE",
    ]
    for e in evidence:
        lines.append(f"{e.role} | {e.company}")
        dates = " – ".join(filter(None, (e.start, e.end)))
        if dates:
            lines.append(dates)
        lines.extend([e.text, ""])
    claims: list[str] = []
    for item in evidence:
        for line in item.text.splitlines():
            cleaned = line.strip(" •-\t")
            if len(cleaned) >= 36:
                claims.append(cleaned)
    ranked = sorted(
        claims,
        key=lambda claim: -sum(includes(claim, token) for token in (job.title + " " + job.description).split() if len(token) > 3),
    )
    body = ranked[:3] or [e.text for e in evidence[:3]]
    skill_line = ", ".join(skills[:6]) if skills else ""
    opening = f"I am applying for the {job.title} role at {job.company}."
    if skill_line:
        opening += f" My background includes {skill_line}."
    letter = (
        "Dear Hiring Team,\n\n"
        + opening
        + "\n\n"
        + "\n\n".join(body)
        + f"\n\nI would welcome a conversation about how this experience could support the {job.title} work at {job.company}."
        + f"\n\nBest regards,\n{profile.name}"
    )
    return ResumeResponse(
        content="\n".join(lines),
        coverLetter=letter,
        evidenceIds=[e.id for e in evidence],
        method="ai-selected" if ids else "rule-ranked",
    )
