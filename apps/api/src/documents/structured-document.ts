import type { Response } from "express";
import { Document, Packer, Paragraph, TextRun } from "docx";
import type { StructuredResume } from "@jobnester/core";
import {
  markdownFromStructured,
  plainTextFromStructured,
} from "@jobnester/core";
import { renderPdfFromHtml, renderPdf } from "./pdf-render.js";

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
  const blocks: string[] = [];
  if (doc.title?.trim())
    blocks.push(`<h1>${escapeHtml(doc.title.trim())}</h1>`);
  for (const section of doc.sections || []) {
    if (section.heading?.trim())
      blocks.push(`<h2>${escapeHtml(section.heading.trim())}</h2>`);
    for (const line of section.lines || []) {
      const html = (line || [])
        .map((run) => {
          const safe = escapeHtml(run.text || "");
          return run.bold ? `<strong>${safe}</strong>` : safe;
        })
        .join("");
      blocks.push(`<p>${html || "&nbsp;"}</p>`);
    }
  }
  return `<!doctype html>
<html><head><meta charset="utf-8"/><title>${escapeHtml(title)}</title>
<style>
  @page { margin: 18mm 16mm; }
  body { font-family: "Helvetica Neue", Helvetica, Arial, sans-serif; color: #15202b; font-size: 11pt; line-height: 1.45; }
  h1 { font-size: 20pt; margin: 0 0 10pt; letter-spacing: -0.02em; }
  h2 { font-size: 11pt; margin: 16pt 0 6pt; text-transform: uppercase; letter-spacing: 0.08em; border-bottom: 1px solid #d7dde5; padding-bottom: 4pt; }
  p { margin: 0 0 4pt; white-space: pre-wrap; }
  strong { font-weight: 700; }
</style></head><body>${blocks.join("")}</body></html>`;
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
          spacing: { after: 160 },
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
            spacing: { before: 180, after: 100 },
            children: [
              new TextRun({
                text: section.heading.trim(),
                font: "Arial",
                size: 22,
                bold: true,
              }),
            ],
          }),
        );
      }
      for (const line of section.lines || []) {
        children.push(
          new Paragraph({
            spacing: { after: 80 },
            children: (line || []).map(
              (run) =>
                new TextRun({
                  text: run.text || "",
                  font: "Arial",
                  size: 21,
                  bold: !!run.bold,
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
  const pdf =
    (await renderPdfFromHtml(html)) ||
    (await renderPdf(name, plainTextFromStructured(doc)));
  res.type("application/pdf").send(pdf);
}

export function structuredAsMarkdown(doc: StructuredResume) {
  return markdownFromStructured(doc);
}
