import type { Response } from "express";
import {
  AlignmentType,
  BorderStyle,
  Document,
  Packer,
  Paragraph,
  TabStopPosition,
  TabStopType,
  TextRun,
} from "docx";
import type { StructuredResume } from "@jobnester/core";
import { markdownFromStructured } from "@jobnester/core";
import { renderPdfFromHtml } from "./pdf-render.js";
import { resumeLayout, runText } from "./resume-layout.js";
import { renderStructuredPdfkit } from "./structured-pdf.js";

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function structuredDocumentHtml(
  title: string,
  doc: StructuredResume,
): string {
  const blocks = resumeLayout(doc).map((block) => {
    const content = block.runs
      .map(({ text, bold }) => {
        const safe = escapeHtml(text);
        if (!safe) return "";
        if (block.kind === "role" || block.kind === "title" || block.kind === "subtitle")
          return `<strong>${safe}</strong>`;
        if (bold) return `<strong class="kw">${safe}</strong>`;
        return safe;
      })
      .join("");
    if (block.kind === "role" && block.right) {
      return `<div class="role-row"><span class="role-left">${content}</span><span class="role-right">${escapeHtml(block.right)}</span></div>`;
    }
    const tag =
      block.kind === "title" ? "h1" : block.kind === "heading" ? "h2" : "p";
    const marker = block.marker
      ? `<span class="marker">${escapeHtml(block.marker)}</span>`
      : "";
    return `<${tag} class="${block.kind}">${marker}${content}</${tag}>`;
  });

  return `<!doctype html>
<html><head><meta charset="utf-8"/><title>${escapeHtml(title)}</title>
<style>
  @page { margin: 14mm 15mm; }
  body {
    margin: 0;
    font: 10pt/1.38 "Helvetica Neue", Helvetica, Arial, sans-serif;
    color: #1f2937;
  }
  h1, h2, p, div { margin: 0; }
  .title {
    font-size: 18pt;
    line-height: 1.15;
    letter-spacing: 0.04em;
    text-align: center;
    text-transform: uppercase;
    color: #0f172a;
    margin-bottom: 3pt;
  }
  .subtitle {
    font-size: 10.5pt;
    font-weight: 700;
    text-align: center;
    text-transform: uppercase;
    letter-spacing: 0.03em;
    color: #1e293b;
    margin-bottom: 5pt;
  }
  .contact {
    text-align: center;
    font-size: 9pt;
    color: #475569;
    margin-bottom: 1.5pt;
  }
  .heading {
    font-size: 10pt;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: #0f172a;
    margin: 15pt 0 6pt;
    padding-bottom: 3.5pt;
    border-bottom: 1pt solid #0f172a;
    break-after: avoid;
  }
  .role-row {
    display: flex;
    justify-content: space-between;
    gap: 12pt;
    align-items: baseline;
    margin: 10pt 0 2pt;
    break-after: avoid;
  }
  .role-left {
    font-size: 10pt;
    font-weight: 700;
    color: #0f172a;
    flex: 1;
    min-width: 0;
  }
  .role-right {
    font-size: 9pt;
    color: #334155;
    white-space: nowrap;
    text-align: right;
  }
  .role {
    font-size: 10pt;
    font-weight: 700;
    margin: 10pt 0 2pt;
    break-after: avoid;
  }
  .employer {
    font-size: 9pt;
    color: #475569;
    margin-bottom: 4pt;
    break-after: avoid;
  }
  .body { margin-bottom: 5pt; line-height: 1.42; }
  .list {
    padding-left: 14pt;
    text-indent: -14pt;
    margin-bottom: 3.25pt;
    line-height: 1.4;
    break-inside: avoid;
  }
  .marker { display: inline-block; width: 14pt; text-indent: 0; }
  strong { font-weight: 700; }
  strong.kw, .kw {
    background: #fff3bf;
    font-weight: 700;
    padding: 0 1px;
  }
</style></head><body>${blocks.join("\n")}</body></html>`;
}

export async function structuredDocumentResponse(
  res: Response,
  doc: StructuredResume,
  format: string,
  name: string,
) {
  res.setHeader("Cache-Control", "private, no-store");
  const safe = name.replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, 100) || "resume";
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="${safe}.${format === "docx" ? "docx" : "pdf"}"`,
  );
  if (format === "docx") {
    const blocks = resumeLayout(doc);
    const children: Paragraph[] = [];
    for (const block of blocks) {
      if (block.kind === "role" && block.right) {
        children.push(
          new Paragraph({
            spacing: { before: 140, after: 40 },
            tabStops: [
              { type: TabStopType.RIGHT, position: TabStopPosition.MAX },
            ],
            children: [
              new TextRun({
                text: runText(block.runs),
                font: "Arial",
                size: 21,
                bold: true,
              }),
              new TextRun({ text: "\t", font: "Arial", size: 19 }),
              new TextRun({
                text: block.right,
                font: "Arial",
                size: 19,
                color: "334155",
              }),
            ],
          }),
        );
        continue;
      }
      const align =
        block.align === "center" ||
        block.kind === "title" ||
        block.kind === "subtitle" ||
        block.kind === "contact"
          ? AlignmentType.CENTER
          : AlignmentType.LEFT;
      children.push(
        new Paragraph({
          spacing: {
            before:
              block.kind === "heading" ? 220 : block.kind === "role" ? 140 : 0,
            after:
              block.kind === "heading"
                ? 80
                : block.kind === "list"
                  ? 40
                  : 60,
          },
          alignment: align,
          indent: block.marker ? { left: 180 } : undefined,
          border:
            block.kind === "heading"
              ? {
                  bottom: {
                    style: BorderStyle.SINGLE,
                    size: 12,
                    color: "0F172A",
                    space: 4,
                  },
                }
              : undefined,
          children: [
            ...(block.marker
              ? [
                  new TextRun({
                    text: `${block.marker} `,
                    font: "Arial",
                    size: 20,
                  }),
                ]
              : []),
            ...block.runs.map(
              (run) =>
                new TextRun({
                  text: run.text || "",
                  font: "Arial",
                  size:
                    block.kind === "title"
                      ? 36
                      : block.kind === "subtitle"
                        ? 21
                        : block.kind === "contact"
                          ? 18
                          : block.kind === "heading"
                            ? 21
                            : 20,
                  bold:
                    !!run.bold ||
                    block.kind === "title" ||
                    block.kind === "subtitle" ||
                    block.kind === "heading" ||
                    block.kind === "role",
                  highlight: run.bold ? "yellow" : undefined,
                }),
            ),
          ],
        }),
      );
    }
    const packed = new Document({
      sections: [{ properties: {}, children }],
    });
    res
      .type(
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      )
      .send(await Packer.toBuffer(packed));
    return;
  }

  const html = structuredDocumentHtml(name, doc);
  const fromBrowser = await renderPdfFromHtml(html);
  const pdf = fromBrowser || (await renderStructuredPdfkit(doc));
  res.type("application/pdf").send(pdf);
}

export function structuredAsMarkdown(doc: StructuredResume) {
  return markdownFromStructured(doc);
}
