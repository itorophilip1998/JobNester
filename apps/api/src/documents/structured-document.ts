import type { Response } from "express";
import { Document, Packer, Paragraph, TextRun, BorderStyle } from "docx";
import type { StructuredResume } from "@jobnester/core";
import { markdownFromStructured } from "@jobnester/core";
import { renderPdfFromHtml } from "./pdf-render.js";
import { resumeLayout } from "./resume-layout.js";
import { renderStructuredPdfkit } from "./structured-pdf.js";

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function lineText(line: { text?: string; bold?: boolean }[]) {
  return (line || []).map((r) => r.text || "").join("");
}

export function structuredDocumentHtml(
  title: string,
  doc: StructuredResume,
): string {
  const blocks = resumeLayout(doc).map((block) => {
    const content = block.runs
      .map(({ text, bold }) => {
        const safe = escapeHtml(text);
        return bold ? `<strong>${safe}</strong>` : safe;
      })
      .join("");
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
  @page { margin: 15mm 17mm; }
  body { margin: 0; font: 10.5pt/1.34 Arial, Helvetica, sans-serif; color: #1f2937; }
  h1, h2, p { margin: 0; }
  .title { font-size: 24pt; line-height: 1.1; margin-bottom: 4pt; color: #111827; }
  .subtitle { font-size: 13pt; font-weight: 700; margin-bottom: 6pt; color: #243850; }
  .contact, .employer { color: #465569; }
  .contact { font-size: 9.5pt; margin-bottom: 2pt; }
  .heading {
    font-size: 12pt; text-transform: uppercase; letter-spacing: .06em;
    color: #243850; margin: 13pt 0 6pt; padding-bottom: 3pt;
    border-bottom: .7pt solid #b7c1cd; break-after: avoid;
  }
  .role { font-size: 11pt; font-weight: 700; margin: 8pt 0 2pt; break-after: avoid; }
  .employer { font-size: 10pt; margin-bottom: 4pt; break-after: avoid; }
  p { orphans: 2; widows: 2; overflow-wrap: anywhere; }
  .body { margin-bottom: 4pt; }
  .list { padding-left: 18pt; text-indent: -18pt; margin-bottom: 3pt; break-inside: avoid; }
  .marker { display: inline-block; width: 18pt; text-indent: 0; }
  strong { font-weight: 700; }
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
    const children: Paragraph[] = [];
    if (doc.title?.trim()) {
      children.push(
        new Paragraph({
          spacing: { after: 80 },
          alignment: "center",
          children: [
            new TextRun({
              text: doc.title.trim(),
              font: "Arial",
              size: 36,
              bold: true,
            }),
          ],
        }),
      );
    }
    for (const section of doc.sections || []) {
      if (section.heading?.trim()) {
        children.push(
          new Paragraph({
            spacing: { before: 200, after: 60 },
            border: {
              bottom: {
                style: BorderStyle.SINGLE,
                size: 12,
                color: "111827",
                space: 4,
              },
            },
            children: [
              new TextRun({
                text: section.heading.trim().toUpperCase(),
                font: "Arial",
                size: 21,
                bold: true,
              }),
            ],
          }),
        );
      }
      for (const line of section.lines || []) {
        const plain = lineText(line).trim();
        const bullet = /^(\u2022|-|\*|·)\s+/.test(plain);
        children.push(
          new Paragraph({
            spacing: { after: 60 },
            indent: bullet ? { left: 180 } : undefined,
            children: (line || []).map(
              (run, idx) =>
                new TextRun({
                  text:
                    bullet && idx === 0
                      ? `• ${(run.text || "").replace(/^(\u2022|-|\*|·)\s+/, "")}`
                      : run.text || "",
                  font: "Arial",
                  size: 20,
                  bold: !!run.bold,
                  highlight: run.bold ? "yellow" : undefined,
                }),
            ),
          }),
        );
      }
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
