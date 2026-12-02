import PDFDocument from "pdfkit";
import type { StructuredResume } from "@jobnester/core";
import { resumeLayout, runText, type ResumeBlock } from "./resume-layout.js";

const styles = {
  title: { size: 24, before: 0, after: 4, color: "#111827", bold: true },
  subtitle: { size: 13, before: 0, after: 6, color: "#243850", bold: true },
  contact: { size: 9.5, before: 0, after: 2, color: "#465569", bold: false },
  heading: { size: 12, before: 13, after: 8, color: "#243850", bold: true },
  role: { size: 11, before: 8, after: 2, color: "#111827", bold: true },
  employer: { size: 10, before: 0, after: 4, color: "#465569", bold: false },
  body: { size: 10.5, before: 0, after: 4, color: "#1f2937", bold: false },
  list: { size: 10.5, before: 0, after: 3, color: "#1f2937", bold: false },
} satisfies Record<ResumeBlock["kind"], object>;

export function renderStructuredPdfkit(doc: StructuredResume): Promise<Buffer> {
  const blocks = resumeLayout(doc);
  return new Promise((resolve, reject) => {
    const pdf = new PDFDocument({
      size: "LETTER",
      margins: { top: 44, bottom: 44, left: 49, right: 49 },
      info: {
        Title: blocks[0]?.kind === "title" ? runText(blocks[0].runs) : "Resume",
        Author: "JobNester Resume Studio",
      },
    });
    const chunks: Buffer[] = [];
    pdf.on("data", (chunk) => chunks.push(chunk));
    pdf.on("end", () => resolve(Buffer.concat(chunks)));
    pdf.on("error", reject);

    const left = pdf.page.margins.left;
    const width = pdf.page.width - left - pdf.page.margins.right;
    const font = (bold: boolean) => (bold ? "Helvetica-Bold" : "Helvetica");
    const lineGap = 2.3;

    for (const [index, block] of blocks.entries()) {
      const style = styles[block.kind];
      const textWidth = width - (block.marker ? 18 : 0);
      const x = left + (block.marker ? 18 : 0);
      const text = runText(block.runs);
      const keepWithNext =
        block.kind === "heading" ||
        block.kind === "role" ||
        block.kind === "employer";
      const reserve =
        keepWithNext && blocks[index + 1]
          ? block.kind === "role"
            ? 34
            : 22
          : 0;
      const height = pdf
        .font(font(true))
        .fontSize(style.size)
        .heightOfString(text, { width: textWidth, lineGap });
      const bottom = pdf.page.height - pdf.page.margins.bottom;
      const required = style.before + height + style.after + reserve;
      if (pdf.y + required > bottom && required < bottom - pdf.page.margins.top)
        pdf.addPage();
      if (pdf.y > pdf.page.margins.top) pdf.y += style.before;

      if (block.marker) {
        pdf
          .font(font(false))
          .fontSize(style.size)
          .fillColor(style.color)
          .text(block.marker, left, pdf.y, { lineBreak: false });
      }
      for (const [runIndex, run] of block.runs.entries()) {
        pdf
          .font(font(style.bold || !!run.bold))
          .fontSize(style.size)
          .fillColor(style.color);
        const options = {
          width: textWidth,
          continued: runIndex < block.runs.length - 1,
          lineGap,
        };
        if (runIndex === 0) pdf.text(run.text, x, pdf.y, options);
        else pdf.text(run.text, options);
      }
      if (block.kind === "heading") {
        pdf
          .save()
          .strokeColor("#b7c1cd")
          .lineWidth(0.7)
          .moveTo(left, pdf.y + 1)
          .lineTo(left + width, pdf.y + 1)
          .stroke()
          .restore();
      }
      pdf.y += style.after;
    }
    pdf.end();
  });
}
