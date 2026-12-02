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
  /** Far-right meta (usually dates). */
  right?: string;
  marker?: string;
  align?: "left" | "center";
};

const SECTION =
  /^(?:(?:professional |career )?(?:summary|experience)|work experience|(?:technical |core )?(?:skills|expertise)|(?:selected )?projects|education(?:\s*&\s*professional development)?|professional development|certifications|cover letter)$/i;
const PAGE =
  /^(?:--\s*\d+\s+of\s+\d+\s*--|page\s+\d+(?:\s*(?:of|\/)\s*\d+)?)$/i;
const CONTINUED = /(?:\(continued\)|\|\s*continued)\s*$/i;
const RUNNING_HEADER = /^(.*?)\s*\|\s*.+?\s+\d+$/;
const LIST = /^\s*([•*·-]|\d{1,3}[.)])\s+/;
const MONTH =
  "(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)";
const DATE_TAIL = new RegExp(
  `\\|\\s*((?:${MONTH}\\s+)?(?:19|20)\\d{2}\\s*[–\\-—to]+\\s*(?:(?:${MONTH}\\s+)?(?:Present|(?:19|20)\\d{2}))(?:[^|]*)?|(?:19|20)\\d{2}(?:\\s*[–\\-—]\\s*(?:Present|(?:19|20)\\d{2}).*)?)\\s*$`,
  "i",
);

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

function splitDateRight(runs: ResumeTextRun[]) {
  const text = runText(runs);
  const match = text.match(DATE_TAIL);
  if (!match || match.index == null) return { left: runs, right: "" };
  const left = sliceRuns(runs, 0, match.index).map((run, i, arr) =>
    i === arr.length - 1
      ? { ...run, text: run.text.replace(/\s*\|\s*$/, "").trimEnd() }
      : run,
  );
  return { left: left.filter((r) => r.text.length), right: match[1].trim() };
}

function isContactLine(text: string) {
  return (
    text.length <= 200 &&
    /@|(?:https?:\/\/|linkedin\.com|github\.com)|\+?\d[\d ().-]{7,}\d/i.test(
      text,
    )
  );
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
  const title = (importedName || doc.title?.trim() || "").replace(/\s+\d+$/, "");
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
    ? [
        {
          kind: "title",
          runs: [{ text: title.toUpperCase() }],
          align: "center",
        },
      ]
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
    let right = "";
    let align: ResumeBlock["align"] = "left";
    const previous = blocks.at(-1);

    if (heading || SECTION.test(text)) {
      kind = "heading";
      currentSection = text.toLowerCase();
      inHeader = false;
    } else if (prefix) {
      kind = "list";
      inHeader = false;
    } else if (inHeader && isContactLine(text)) {
      kind = "contact";
      align = "center";
    } else if (inHeader && !subtitleAdded && text.length <= 140) {
      kind = "subtitle";
      align = "center";
      subtitleAdded = true;
    } else if (
      (/experience/.test(currentSection) || /education/.test(currentSection)) &&
      text.length < 180 &&
      DATE_TAIL.test(text)
    ) {
      kind = "role";
      const split = splitDateRight(bodyRuns);
      blocks.push({
        kind: "role",
        runs: split.left.length ? split.left : bodyRuns,
        right: split.right,
        align: "left",
      });
      joinWrapped = false;
      inHeader = false;
      continue;
    } else if (
      previous?.kind === "role" &&
      text.length < 125 &&
      !/[.!?]$/.test(text) &&
      !DATE_TAIL.test(text)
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

    const finalRuns =
      kind === "subtitle"
        ? [{ text: runText(bodyRuns).toUpperCase() }]
        : kind === "heading"
          ? [{ text: runText(bodyRuns).toUpperCase() }]
          : bodyRuns;

    blocks.push({
      kind,
      runs: finalRuns,
      align,
      ...(right ? { right } : {}),
      ...(prefix ? { marker: /^\d/.test(prefix[1]) ? prefix[1] : "•" } : {}),
    });
    joinWrapped = kind === "body" || kind === "list";
  }
  return blocks;
}
