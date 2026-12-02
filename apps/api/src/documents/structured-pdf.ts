import PDFDocument from "pdfkit";
import type { StructuredResume } from "@jobnester/core";
import { resumeLayout, runText, type ResumeBlock } from "./resume-layout.js";

const styles = {
  title: {
    size: 18,
    before: 0,
    after: 3,
    color: "#0f172a",
    bold: true,
    align: "center" as const,
  },
  subtitle: {
    size: 10.5,
    before: 0,
    after: 5,
    color: "#1e293b",
    bold: true,
    align: "center" as const,
  },
  contact: {
    size: 9,
    before: 0,
    after: 1.5,
    color: "#475569",
    bold: false,
    align: "center" as const,
  },
  heading: {
    size: 10.5,
    before: 14,
    after: 6,
    color: "#0f172a",
    bold: true,
    align: "left" as const,
  },
  role: {
    size: 10.5,
    before: 9,
    after: 1.5,
    color: "#0f172a",
    bold: true,
    align: "left" as const,
  },
  employer: {
    size: 9.5,
    before: 0,
    after: 3.5,
    color: "#475569",
    bold: false,
    align: "left" as const,
  },
  body: {
    size: 10,
    before: 0,
    after: 3.5,
    color: "#1f2937",
    bold: false,
    align: "left" as const,
  },
  list: {
    size: 10,
    before: 0,
    after: 2.5,
    color: "#1f2937",
    bold: false,
    align: "left" as const,
  },
} satisfies Record<
  ResumeBlock["kind"],
  {
    size: number;
    before: number;
    after: number;
    color: string;
    bold: boolean;
    align: "left" | "center";
  }
>;

export function renderStructuredPdfkit(doc: StructuredResume): Promise<Buffer> {
  const blocks = resumeLayout(doc);
  return new Promise((resolve, reject) => {
    const pdf = new PDFDocument({
      size: "LETTER",
      margins: { top: 40, bottom: 40, left: 48, right: 48 },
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
    const lineGap = 1.8;

    const writeRuns = (
      runs: { text: string; bold?: boolean }[],
      opts: {
        size: number;
        color: string;
        forceBold?: boolean;
        x: number;
        width: number;
        align: "left" | "center" | "right";
        continued?: boolean;
      },
    ) => {
      for (const [i, run] of runs.entries()) {
        const last = i === runs.length - 1;
        pdf
          .font(font(!!opts.forceBold || !!run.bold))
          .fontSize(opts.size)
          .fillColor(opts.color);
        if (i === 0) {
          pdf.text(run.text || " ", opts.x, pdf.y, {
            width: opts.width,
            align: opts.align,
            continued: !last || !!opts.continued,
            lineGap,
          });
        } else {
          pdf.text(run.text || " ", {
            continued: !last || !!opts.continued,
            lineGap,
          });
        }
      }
    };

    for (const [index, block] of blocks.entries()) {
      const style = styles[block.kind];
      const align = block.align || style.align;
      const indent = block.marker ? 14 : 0;
      const textWidth = width - indent;
      const x = left + indent;
      const keepWithNext =
        block.kind === "heading" ||
        block.kind === "role" ||
        block.kind === "employer";
      const reserve =
        keepWithNext && blocks[index + 1]
          ? block.kind === "role"
            ? 36
            : 24
          : 0;

      // Measure
      const measureText = block.right
        ? runText(block.runs)
        : runText(block.runs);
      const height = pdf
        .font(font(true))
        .fontSize(style.size)
        .heightOfString(measureText || " ", {
          width: block.right ? textWidth * 0.68 : textWidth,
          lineGap,
        });
      const bottom = pdf.page.height - pdf.page.margins.bottom;
      if (
        pdf.y + style.before + height + style.after + reserve > bottom &&
        style.before + height + style.after + reserve <
          bottom - pdf.page.margins.top
      )
        pdf.addPage();

      if (pdf.y > pdf.page.margins.top) pdf.y += style.before;
      const startY = pdf.y;

      if (block.marker) {
        pdf
          .font(font(false))
          .fontSize(style.size)
          .fillColor(style.color)
          .text(block.marker, left, startY, {
            width: 12,
            lineBreak: false,
          });
        pdf.y = startY;
      }

      if (block.kind === "role" && block.right) {
        const dateWidth = Math.min(150, width * 0.32);
        const leftWidth = width - dateWidth - 8;
        writeRuns(block.runs, {
          size: style.size,
          color: style.color,
          forceBold: true,
          x: left,
          width: leftWidth,
          align: "left",
        });
        const afterLeft = pdf.y;
        pdf.y = startY;
        pdf
          .font(font(false))
          .fontSize(style.size - 0.5)
          .fillColor("#334155")
          .text(block.right, left + leftWidth + 8, startY, {
            width: dateWidth,
            align: "right",
            lineGap,
          });
        pdf.y = Math.max(afterLeft, pdf.y);
      } else {
        writeRuns(block.runs, {
          size: style.size,
          color: style.color,
          forceBold: style.bold,
          x,
          width: textWidth,
          align,
        });
      }

      if (block.kind === "heading") {
        const y = pdf.y + 2;
        pdf
          .save()
          .strokeColor("#0f172a")
          .lineWidth(1.15)
          .moveTo(left, y)
          .lineTo(left + width, y)
          .stroke()
          .restore();
        pdf.y = y + 4;
      }

      pdf.y += style.after;
    }
    pdf.end();
  });
}
