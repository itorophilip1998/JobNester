import type { Response } from "express";
import { Document, Packer, Paragraph, TextRun, BorderStyle } from "docx";
import type { StructuredResume } from "@jobnester/core";
import {
  markdownFromStructured,
  plainTextFromStructured,
} from "@jobnester/core";
import { renderPdfFromHtml } from "./pdf-render.js";
import { renderStructuredPdfkit } from "./structured-pdf.js";

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function lineText(
  line: { text?: string; bold?: boolean }[],
) {
  return (line || []).map((r) => r.text || "").join("");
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
      const plain = lineText(line).trim();
      if (!plain) {
        blocks.push(`<div class="spacer"></div>`);
        continue;
      }
      const html = (line || [])
        .map((run) => {
          const safe = escapeHtml(run.text || "");
          if (!safe) return "";
          return run.bold
            ? `<strong class="kw">${safe}</strong>`
            : safe;
        })
        .join("");

      if (/^(\u2022|-|\*|·)\s+/.test(plain)) {
        const cleaned = html.replace(/^(\u2022|-|\*|·)\s+/, "");
        blocks.push(`<li>${cleaned}</li>`);
        continue;
      }

      const contact =
        /@|linkedin\.com|github\.com|\+\d/.test(plain) && plain.length < 180;
      blocks.push(
        `<p class="${contact ? "contact" : "line"}">${html || "&nbsp;"}</p>`,
      );
    }
  }

  // Wrap consecutive li into ul
  const joined = blocks
    .join("\n")
    .replace(/(?:<li>[\s\S]*?<\/li>\n?)+/g, (m) => `<ul>${m}</ul>`);

  return `<!doctype html>
<html><head><meta charset="utf-8"/><title>${escapeHtml(title)}</title>
<style>
  @page { margin: 14mm 14mm; }
  body {
    font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
    color: #0f172a;
    font-size: 10.5pt;
    line-height: 1.38;
    margin: 0;
  }
  h1 {
    font-size: 20pt;
    margin: 0 0 4pt;
    text-align: center;
    letter-spacing: -0.01em;
  }
  h2 {
    font-size: 10.5pt;
    margin: 14pt 0 5pt;
    text-transform: uppercase;
    letter-spacing: 0.1em;
    border-bottom: 1.4px solid #0f172a;
    padding-bottom: 3pt;
  }
  p.line { margin: 0 0 3.5pt; }
  p.contact {
    margin: 0 0 2pt;
    text-align: center;
    font-size: 9pt;
    color: #334155;
  }
  ul {
    margin: 2pt 0 6pt;
    padding-left: 16pt;
  }
  li { margin: 0 0 3pt; }
  .spacer { height: 4pt; }
  strong.kw {
    font-weight: 700;
    background: #fff3bf;
    color: #111827;
    padding: 0 1px;
  }
</style></head><body>${joined}</body></html>`;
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
