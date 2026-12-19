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
  /^(?:(?:areas? of |technical |core |key )?(?:expertise|skills|projects)|(?:professional |career )?(?:summary|profile|experience|objective)|work experience|(?:selected )?projects|education(?:\s*&\s*professional development)?|professional development|certifications|additional training|cover letter|technical skills|key projects)$/i;
const SECTION_TOKEN =
  "(?:Areas? of Expertise|Technical Skills|Core Skills|Key Skills|Key Projects|Selected Projects|Professional Summary|Career Profile|Career Summary|Professional Experience|Work Experience|Professional Development|Additional Training|Cover Letter|Certifications|Education(?:\\s*&\\s*Professional Development)?|Summary|Skills|Experience|Projects|Education)";
const PAGE =
  /^(?:--\s*\d+\s+of\s+\d+\s*--|page\s+\d+(?:\s*(?:of|\/)\s*\d+)?)$/i;
const CONTINUED = /(?:\(continued\)|\|\s*continued)\s*$/i;
const RUNNING_HEADER = /^(.*?)\s*\|\s*.+?\s+\d+$/;
const LIST = /^\s*([•*·-]|\d{1,3}[.)])\s+/;
const MONTH =
  "(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)";
const DATE_RANGE = new RegExp(
  `((?:${MONTH}\\s+)?(?:19|20)\\d{2}\\s*[–\\-—to]+\\s*(?:(?:${MONTH}\\s+)?(?:Present|(?:19|20)\\d{2}))|(?:19|20)\\d{2}\\s*[–\\-—]\\s*(?:Present|(?:19|20)\\d{2}))`,
  "i",
);
const DATE_TAIL = new RegExp(
  `\\|\\s*((?:${MONTH}\\s+)?(?:19|20)\\d{2}\\s*[–\\-—to]+\\s*(?:(?:${MONTH}\\s+)?(?:Present|(?:19|20)\\d{2}))(?:[^|]*)?|(?:19|20)\\d{2}(?:\\s*[–\\-—]\\s*(?:Present|(?:19|20)\\d{2}).*)?)\\s*$`,
  "i",
);
const HEADING_PREFIX = new RegExp(`^(${SECTION_TOKEN})\\s+(.+)$`, "i");
const HEADING_SUFFIX = new RegExp(`^(.*?)\\s+(${SECTION_TOKEN})$`, "i");
const ROLE_AFTER_SENTENCE = new RegExp(
  `([.!?])\\s+([A-Z][^.]{5,140}?\\s+(?:${MONTH}\\s+)?(?:19|20)\\d{2}\\s*[–\\-—to]+\\s*(?:(?:${MONTH}\\s+)?(?:Present|(?:19|20)\\d{2}))\\s+.+)`,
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

/**
 * Parse "Role Title Apr 2025 – Present Company | Remote | Full-Time"
 * into role + date + employer when the pipe-before-date convention is missing.
 */
function splitInlineRole(text: string) {
  const match = text.match(DATE_RANGE);
  if (!match || match.index == null || match.index < 3) return null;
  const title = text.slice(0, match.index).trim().replace(/[|–\-—]\s*$/, "");
  let date = match[0].trim();
  let after = text.slice(match.index + match[0].length).trim();
  const progress = after.match(/^\(([^)]{3,40})\)\s*(.*)$/);
  if (progress) {
    date = `${date} (${progress[1]})`;
    after = progress[2].trim();
  }
  if (!title || title.length > 120) return null;
  // Avoid treating prose sentences as roles.
  if (/[.!?]$/.test(title) || title.split(/\s+/).length > 14) return null;
  return {
    title,
    date,
    employer: after.replace(/^\|\s*/, "").trim(),
  };
}

function isContactLine(text: string) {
  return (
    text.length <= 200 &&
    /@|(?:https?:\/\/|linkedin\.com|github\.com)|\+?\d[\d ().-]{7,}\d/i.test(
      text,
    )
  );
}

function looksLikeRoleLine(text: string) {
  if (text.length > 220 || text.length < 8) return false;
  if (LIST.test(text) || SECTION.test(text)) return false;
  if (DATE_TAIL.test(text)) return true;
  return !!splitInlineRole(text);
}

function looksLikeHeading(text: string, { allowAllCaps = true } = {}) {
  if (!text || text.length > 80) return false;
  if (SECTION.test(text)) return true;
  if (
    allowAllCaps &&
    text === text.toUpperCase() &&
    text.length >= 4 &&
    text.length <= 60 &&
    !/@|\d{4}/.test(text) &&
    !isContactLine(text)
  )
    return true;
  return false;
}

function peelHeadingSuffix(text: string): { body: string; heading?: string } {
  const suffix = text.match(HEADING_SUFFIX);
  if (suffix && SECTION.test(suffix[2]) && suffix[1].trim().length > 12) {
    return { body: suffix[1].trim(), heading: suffix[2].trim() };
  }
  return { body: text };
}

function stripRunningFooter(text: string) {
  return text
    .replace(
      /\s+[A-Z][A-Z .'-]{2,}\s*\|\s*[A-Z][A-Z0-9 &\-/]*-?\s*$/g,
      "",
    )
    .replace(/\s+[A-Z][A-Z &\-/]{8,}\s+\d+\s*$/g, "")
    .trim();
}

/** Previous line is a title fragment waiting for the date line (e.g. "DevOps" + "Engineer … Nov 2024"). */
function isRoleTitleFragment(text: string) {
  const t = text.trim();
  if (!t || t.length > 60 || /[.!?]$/.test(t) || DATE_RANGE.test(t)) return false;
  if (LIST.test(t) || SECTION.test(t) || isContactLine(t)) return false;
  return /^[A-Z][\w/&+.-]*(?:\s+[A-Z][\w/&+.-]*){0,4}$/.test(t);
}

function isNoiseLine(text: string, runningHeader?: string) {
  if (PAGE.test(text) || RUNNING_HEADER.test(text)) return true;
  if (
    runningHeader &&
    text.replace(/\s+\d+$/, "").toLowerCase() === runningHeader
  )
    return true;
  // Soft wrap of running footer: "PHILIP … | FULL-" then "STACK & PLATFORM ENGINEERING 2"
  if (/^[A-Z][A-Z &\-/]{8,}\s+\d+$/.test(text) && !DATE_RANGE.test(text))
    return true;
  return false;
}

/** Expand one raw line into atomic pieces (heading / role / body). */
function explodeLine(text: string): string[] {
  const out: string[] = [];
  let rest = text.trim();
  if (!rest) return out;

  const prefix = rest.match(HEADING_PREFIX);
  if (prefix && SECTION.test(prefix[1])) {
    out.push(prefix[1].trim());
    rest = prefix[2].trim();
  }

  const suffix = rest.match(HEADING_SUFFIX);
  if (suffix && SECTION.test(suffix[2]) && suffix[1].trim().length > 20) {
    rest = suffix[1].trim();
    // Process body first, then heading.
    out.push(...explodeBodyWithRoles(rest));
    out.push(suffix[2].trim());
    return out;
  }

  out.push(...explodeBodyWithRoles(rest));
  return out;
}

function explodeBodyWithRoles(text: string): string[] {
  const parts: string[] = [];
  let rest = text.trim();
  while (rest) {
    const glued = rest.match(ROLE_AFTER_SENTENCE);
    if (glued && glued.index != null) {
      const before = rest.slice(0, glued.index + 1).trim();
      const after = glued[2].trim();
      if (before) parts.push(before);
      if (looksLikeRoleLine(after) || splitInlineRole(after)) {
        parts.push(after);
        break;
      }
      // Not a real role — keep scanning after the false match.
      parts.push(before);
      rest = after;
      continue;
    }
    parts.push(rest);
    break;
  }
  return parts.filter(Boolean);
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
  let pendingRoleTitle = "";

  const pushRoleFromText = (text: string) => {
    const combined = pendingRoleTitle
      ? `${pendingRoleTitle} ${text}`.replace(/\s+/g, " ").trim()
      : text;
    pendingRoleTitle = "";
    const pipeSplit = splitDateRight([{ text: combined }]);
    if (pipeSplit.right) {
      blocks.push({
        kind: "role",
        runs: pipeSplit.left.length ? pipeSplit.left : [{ text: combined }],
        right: pipeSplit.right,
        align: "left",
      });
      return;
    }
    const inline = splitInlineRole(combined);
    if (inline) {
      blocks.push({
        kind: "role",
        runs: [{ text: inline.title }],
        right: inline.date,
        align: "left",
      });
      if (inline.employer) {
        blocks.push({
          kind: "employer",
          runs: [{ text: inline.employer }],
          align: "left",
        });
        lastEmployer = inline.employer.split("|", 1)[0].trim().toLowerCase();
      }
      return;
    }
    blocks.push({ kind: "body", runs: [{ text: combined }], align: "left" });
  };

  for (const { runs, heading } of source) {
    const raw = runText(runs);
    const text = raw.trim();
    if (!text) {
      joinWrapped = false;
      continue;
    }
    if (isNoiseLine(text, runningHeader)) continue;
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

    const pieces =
      heading || LIST.test(raw)
        ? [text]
        : explodeLine(text);

    for (const piece of pieces) {
      const pieceText = piece.trim();
      if (!pieceText || isNoiseLine(pieceText, runningHeader)) continue;

      const prefix = pieceText.match(LIST) || (LIST.test(raw) && pieces.length === 1 ? raw.match(LIST) : null);
      const bodyRuns =
        pieces.length === 1 && !heading
          ? sliceRuns(
              runs,
              prefix?.[0].length ?? raw.indexOf(text),
              raw.trimEnd().length,
            )
          : [{ text: pieceText.replace(LIST, "") }];
      const contentText = runText(bodyRuns).trim() || pieceText.replace(LIST, "").trim();
      let kind: ResumeBlock["kind"] = "body";
      let align: ResumeBlock["align"] = "left";
      const previous = blocks.at(-1);

      // While still in the name/contact header, never promote all-caps job titles to section headings.
      if (heading || looksLikeHeading(pieceText, { allowAllCaps: !inHeader })) {
        pendingRoleTitle = "";
        kind = "heading";
        currentSection = pieceText.toLowerCase();
        inHeader = false;
        joinWrapped = false;
        blocks.push({
          kind,
          runs: [{ text: contentText.toUpperCase() }],
          align: "left",
        });
        continue;
      }

      if (prefix || LIST.test(pieceText)) {
        inHeader = false;
        const markerMatch = pieceText.match(LIST) || prefix;
        // Preserve original runs (bold/keyword marks) when the line was not exploded.
        const originalListRuns =
          pieces.length === 1
            ? bodyRuns
            : [{ text: pieceText.replace(LIST, "").trim() }];
        const marker =
          markerMatch && /^\d/.test(markerMatch[1]) ? markerMatch[1] : "•";
        let listText = stripRunningFooter(runText(originalListRuns));
        const peeled = peelHeadingSuffix(listText);
        listText = peeled.body;

        const emitHeading = () => {
          if (!peeled.heading) return;
          blocks.push({
            kind: "heading",
            runs: [{ text: peeled.heading.toUpperCase() }],
            align: "left",
          });
          currentSection = peeled.heading.toLowerCase();
        };

        // Split a role glued onto the end of a bullet.
        const glued = listText.match(ROLE_AFTER_SENTENCE);
        if (glued && glued.index != null && looksLikeRoleLine(glued[2].trim())) {
          blocks.push({
            kind: "list",
            runs: [{ text: listText.slice(0, glued.index + 1).trim() }],
            align: "left",
            marker,
          });
          pushRoleFromText(glued[2].trim());
          emitHeading();
          joinWrapped = false;
          continue;
        }

        // Soft-wrapped title fragment at end of bullet: "... releases. DevOps"
        const frag = listText.match(
          /([.!?])\s+([A-Z][\w/&+.-]*(?:\s+[A-Z][\w/&+.-]*){0,4})\s*$/,
        );
        if (frag && frag.index != null && isRoleTitleFragment(frag[2])) {
          pendingRoleTitle = pendingRoleTitle
            ? `${pendingRoleTitle} ${frag[2]}`
            : frag[2];
          listText = listText.slice(0, frag.index + 1).trim();
        }

        const listRuns =
          listText === runText(originalListRuns)
            ? originalListRuns
            : [{ text: listText }];
        blocks.push({
          kind: "list",
          runs: listRuns,
          align: "left",
          marker,
        });
        if (peeled.heading) {
          emitHeading();
          joinWrapped = false;
          continue;
        }
        joinWrapped = !pendingRoleTitle;
        continue;
      }

      if (inHeader && isContactLine(pieceText)) {
        kind = "contact";
        align = "center";
        blocks.push({ kind, runs: bodyRuns, align });
        joinWrapped = false;
        continue;
      }

      if (inHeader && !subtitleAdded && pieceText.length <= 140) {
        kind = "subtitle";
        align = "center";
        subtitleAdded = true;
        blocks.push({
          kind,
          runs: [{ text: contentText.toUpperCase() }],
          align,
        });
        joinWrapped = false;
        continue;
      }

      // Continue employer meta split across lines: "Miatech | Remote |" + "Contract"
      if (
        previous?.kind === "employer" &&
        /^[A-Za-z][\w /-]*$/.test(contentText) &&
        contentText.length <= 40 &&
        /\|\s*$/.test(runText(previous.runs))
      ) {
        const merged = `${runText(previous.runs)} ${contentText}`
          .replace(/\s+\|\s+/g, " | ")
          .replace(/\s{2,}/g, " ")
          .trim();
        previous.runs = [{ text: merged }];
        lastEmployer = merged.split("|", 1)[0].trim().toLowerCase();
        joinWrapped = false;
        continue;
      }

      // Soft-wrapped role title fragment ("DevOps" / "Lead Full-Stack") before the dated line.
      if (
        !inHeader &&
        isRoleTitleFragment(contentText) &&
        !looksLikeRoleLine(contentText)
      ) {
        pendingRoleTitle = pendingRoleTitle
          ? `${pendingRoleTitle} ${contentText}`
          : contentText;
        joinWrapped = false;
        continue;
      }
      if (pendingRoleTitle && looksLikeRoleLine(contentText)) {
        pushRoleFromText(contentText);
        joinWrapped = false;
        inHeader = false;
        continue;
      }
      if (pendingRoleTitle) {
        // Fragment was a false positive — emit as body.
        blocks.push({
          kind: "body",
          runs: [{ text: pendingRoleTitle }],
          align: "left",
        });
        pendingRoleTitle = "";
      }

      if (
        (/experience/.test(currentSection) ||
          /education/.test(currentSection) ||
          !currentSection) &&
        looksLikeRoleLine(contentText)
      ) {
        pushRoleFromText(contentText);
        joinWrapped = false;
        inHeader = false;
        continue;
      }

      if (
        previous?.kind === "role" &&
        contentText.length < 125 &&
        !/[.!?]$/.test(contentText) &&
        !DATE_TAIL.test(contentText) &&
        !looksLikeRoleLine(contentText)
      ) {
        kind = "employer";
        lastEmployer = contentText.split("|", 1)[0].trim().toLowerCase();
        blocks.push({ kind, runs: [{ text: contentText }], align: "left" });
        joinWrapped = false;
        inHeader = false;
        continue;
      }

      inHeader = false;
      const shouldJoin =
        reflow &&
        joinWrapped &&
        previous &&
        (previous.kind === "list" || previous.kind === "body") &&
        !looksLikeHeading(contentText) &&
        !looksLikeRoleLine(contentText) &&
        !isRoleTitleFragment(contentText) &&
        !/^[^:]{1,40}:\s/.test(contentText) &&
        !/education|certif|project|training/i.test(currentSection) &&
        !(
          /[.!?]\s*$/.test(runText(previous.runs)) &&
          /^[A-Z]/.test(contentText) &&
          (DATE_RANGE.test(contentText) || isRoleTitleFragment(contentText))
        );

      if (shouldJoin) {
        previous.runs.push({ text: " " }, ...bodyRuns);
        // After joining, peel off a role that got glued onto the previous bullet.
        const joined = runText(previous.runs);
        const cleaned = stripRunningFooter(joined);
        const glued = cleaned.match(ROLE_AFTER_SENTENCE);
        if (glued && glued.index != null && looksLikeRoleLine(glued[2].trim())) {
          previous.runs = [{ text: cleaned.slice(0, glued.index + 1).trim() }];
          pushRoleFromText(glued[2].trim());
          joinWrapped = false;
        } else if (cleaned !== joined) {
          previous.runs = [{ text: cleaned }];
        }
        // else keep original runs (preserves bold/keyword marks)
        continue;
      }

      // Soft-wrapped title fragment after a finished sentence → hold for next role line.
      if (
        previous &&
        (previous.kind === "list" || previous.kind === "body") &&
        /[.!?]\s*$/.test(runText(previous.runs)) &&
        isRoleTitleFragment(contentText)
      ) {
        pendingRoleTitle = contentText;
        joinWrapped = false;
        continue;
      }

      blocks.push({
        kind: "body",
        runs: bodyRuns,
        align: "left",
      });
      joinWrapped = true;
    }
  }
  return blocks;
}
