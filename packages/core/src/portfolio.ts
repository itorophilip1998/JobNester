import type { Portfolio } from "./index.js";
export const portfolioSections = [
  "work",
  "about",
  "education",
  "resume",
  "certifications",
  "contact",
] as const;
export type PortfolioSection = (typeof portfolioSections)[number];
export function normalizeSectionOrder(
  order?: string[] | null,
): PortfolioSection[] {
  const allowed = new Set<string>(portfolioSections);
  const next: PortfolioSection[] = [];
  for (const section of order || []) {
    if (allowed.has(section) && !next.includes(section as PortfolioSection))
      next.push(section as PortfolioSection);
  }
  for (const section of portfolioSections) {
    if (next.includes(section)) continue;
    if (section === "education") {
      const aboutIdx = next.indexOf("about");
      next.splice(aboutIdx >= 0 ? aboutIdx + 1 : next.length, 0, section);
    } else next.push(section);
  }
  return next;
}
export function portfolioDefaults(p: Portfolio): Portfolio {
  return {
    ...p,
    layout: p.layout || "studio",
    accentColor: p.accentColor || "#b39af3",
    motion: p.motion || "subtle",
    heroHeading: p.heroHeading || "Thoughtful software.\nMeaningful impact.",
    certifications: p.certifications || [],
    education: p.education || [],
    sectionOrder: normalizeSectionOrder(p.sectionOrder),
    sections: {
      work: true,
      about: true,
      education: true,
      resume: true,
      certifications: true,
      contact: true,
      ...p.sections,
    },
  };
}
export function productLink(p: Portfolio["projects"][number]): string {
  return p.url || p.repositoryUrl || "";
}
/** Plain-text Master CV for PDF export and AI fit scoring. */
export function masterCvText(p: Portfolio): string {
  const lines: string[] = [
    p.name || "Curriculum Vitae",
    p.headline,
    [p.location, p.email, p.github].filter(Boolean).join(" · "),
    "",
  ];
  if (p.bio.trim()) lines.push("SUMMARY", p.bio.trim(), "");
  if (p.skills.length) lines.push("SKILLS", p.skills.join(", "), "");
  if (p.experience.length) {
    lines.push("EXPERIENCE");
    for (const e of p.experience) {
      lines.push(
        `${e.role} — ${e.company}`,
        [e.start, e.end].filter(Boolean).join(" – "),
        e.text,
        "",
      );
    }
  }
  if ((p.education || []).length) {
    lines.push("EDUCATION");
    for (const e of p.education || []) {
      lines.push(
        `${e.degree}${e.field ? ` in ${e.field}` : ""} — ${e.school}`,
        [e.location, e.start, e.end].filter(Boolean).join(" · "),
        e.highlights,
        "",
      );
    }
  }
  if (p.projects.length) {
    lines.push("PROJECTS");
    for (const project of p.projects) {
      lines.push(
        project.title,
        [productLink(project), project.tags.join(", ")]
          .filter(Boolean)
          .join(" · "),
        project.description,
        "",
      );
    }
  }
  if ((p.certifications || []).length) {
    lines.push("CERTIFICATIONS");
    for (const c of p.certifications || []) {
      lines.push(
        `${c.name}${c.issuer ? ` — ${c.issuer}` : ""}`,
        [c.issuedAt, c.credentialUrl].filter(Boolean).join(" · "),
        c.description,
        "",
      );
    }
  }
  return lines.filter((line, i, all) => !(line === "" && all[i - 1] === "")).join("\n");
}
export function publicAssetReferences(p: Portfolio): string[] {
  return [
    ...p.projects.flatMap((x) => [x.image, x.video || ""]),
    ...(p.certifications || []).map((c) => c.image || ""),
    p.resume?.url || "",
    p.avatar || "",
  ].filter(Boolean);
}
