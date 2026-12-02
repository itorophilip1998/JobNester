import type { ResumeTextRun, StructuredResume } from "@jobnester/core";

export type ResumeBlock = {
  kind:
    | "title"
    | "subtitle"
    | "contact"
    | "heading"
    | "role"
    | "employer"
    | "body"
    | "list";
  runs: ResumeTextRun[];
  marker?: string;
};

const SECTION =
  /^(?:(?:professional |career )?(?:summary|experience)|work experience|(?:technical |core )?(?:skills|expertise)|(?:selected )?projects|education(?: & professional development)?|professional development|certifications|cover letter)$/i;
const PAGE =
  /^(?:--\s*\d+\s+of\s+\d+\s*--|page\s+\d+(?:\s*(?:of|\/)\s*\d+)?)$/i;
const CONTINUED = /(?:\(continued\)|\|\s*continued)\s*$/i;
const RUNNING_HEADER = /^(.*?)\s*\|\s*.+?\s+\d+$/;
const LIST = /^\s*([•*·-]|\d{1,3}[.)])\s+/;

export function runText(runs: ResumeTextRun[]) {
  return runs.map((run) => run.text).join("");
}

function sliceRuns(runs: ResumeTextRun[], start: number, end: number) {
  let offset = 0;
  return runs.flatMap((run) => {
    const text = run.text.slice(
      Math.max(0, start - offset),
      Math.max(0, end - offset),
    );
    offset += run.text.length;
    return text ? [{ ...run, text }] : [];
  });
}

export function resumeLayout(doc: StructuredResume): ResumeBlock[] {
  const source = (doc.sections || []).flatMap((section) => [
    ...(section.heading?.trim()
      ? [{ runs: [{ text: section.heading }], heading: true }]
      : []),
    ...(section.lines || []).map((runs) => ({
      runs: runs || [],
      heading: false,
    })),
  ]);
  const numberedTitle = doc.title?.trim().match(RUNNING_HEADER);
  const first = source.find(({ runs }) => runText(runs).trim());
  const importedName =
    first &&
    numberedTitle?.[1].trim().toLowerCase() ===
      runText(first.runs).trim().toLowerCase()
      ? runText(first.runs).trim()
      : "";
  const title = importedName || doc.title?.trim();
  const runningHeader = importedName
    ? doc.title
        ?.trim()
        .replace(/\s+\d+$/, "")
        .toLowerCase()
    : undefined;
  const reflow =
    !!runningHeader ||
    source.some(({ runs }) => PAGE.test(runText(runs).trim()));
  const blocks: ResumeBlock[] = title
    ? [{ kind: "title", runs: [{ text: title }] }]
    : [];
  let inHeader = !!title;
  let subtitleAdded = false;
  let joinWrapped = false;
  let continuationEmployer = "";
  let lastEmployer = "";
  let currentSection = "";

  for (const { runs, heading } of source) {
    const raw = runText(runs);
    const text = raw.trim();
    if (!text) {
      joinWrapped = false;
      continue;
    }
    if (
      PAGE.test(text) ||
      (runningHeader &&
        text.replace(/\s+\d+$/, "").toLowerCase() === runningHeader)
    )
      continue;
    if (CONTINUED.test(text)) {
      continuationEmployer = lastEmployer;
      continue;
    }
    if (continuationEmployer) {
      const repeated = text.toLowerCase() === continuationEmployer;
      continuationEmployer = "";
      if (repeated) continue;
    }
    if (inHeader && title && text.toLowerCase() === title.toLowerCase())
      continue;

    const prefix = raw.match(LIST);
    const bodyRuns = sliceRuns(
      runs,
      prefix?.[0].length ?? raw.indexOf(text),
      raw.trimEnd().length,
    );
    let kind: ResumeBlock["kind"] = "body";
    const previous = blocks.at(-1);
    if (heading || SECTION.test(text)) {
      kind = "heading";
      currentSection = text.toLowerCase();
      inHeader = false;
    } else if (prefix) {
      kind = "list";
      inHeader = false;
    } else if (
      inHeader &&
      text.length <= 180 &&
      /@|(?:https?:\/\/|linkedin\.com|github\.com)|\+?\d[\d ().-]{7,}\d/i.test(
        text,
      )
    ) {
      kind = "contact";
    } else if (inHeader && !subtitleAdded && text.length <= 120) {
      kind = "subtitle";
      subtitleAdded = true;
    } else if (
      /experience/.test(currentSection) &&
      text.length < 155 &&
      /\|\s*(?:(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+)?(?:19|20)\d{2}\b/i.test(
        text,
      )
    ) {
      kind = "role";
    } else if (
      previous?.kind === "role" &&
      text.length < 125 &&
      !/[.!?]$/.test(text)
    ) {
      kind = "employer";
      lastEmployer = text.split("|", 1)[0].trim().toLowerCase();
    } else {
      inHeader = false;
      if (
        reflow &&
        joinWrapped &&
        previous &&
        (previous.kind === "list" || previous.kind === "body") &&
        !/^[^:]{1,40}:\s/.test(text) &&
        !/education|certif/.test(currentSection)
      ) {
        previous.runs.push({ text: " " }, ...bodyRuns);
        continue;
      }
    }

    blocks.push({
      kind,
      runs: bodyRuns,
      ...(prefix ? { marker: /^\d/.test(prefix[1]) ? prefix[1] : "•" } : {}),
    });
    joinWrapped = kind === "body" || kind === "list";
  }
  return blocks;
}
