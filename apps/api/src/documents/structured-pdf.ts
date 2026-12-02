import PDFDocument from "pdfkit";
import type { StructuredResume, ResumeTextRun } from "@jobnester/core";

const SECTION =
  /^(SUMMARY|PROFESSIONAL SUMMARY|SKILLS|TECHNICAL EXPERTISE|TECHNICAL SKILLS|EXPERIENCE|PROFESSIONAL EXPERIENCE|WORK EXPERIENCE|EDUCATION|PROJECTS|CERTIFICATIONS|COVER LETTER)$/i;

function lineText(runs: ResumeTextRun[]) {
  return (runs || []).map((r) => r.text || "").join("");
}

function isBullet(text: string) {
  return /^(\u2022|-|\*|·)\s+/.test(text.trim());
}

function isContactish(text: string) {
  return (
    /@/.test(text) ||
    /\+?\d[\d\s().-]{7,}\d/.test(text) ||
    /linkedin\.com|github\.com|https?:\/\//i.test(text)
  );
}

function writeRichLine(
  pdf: InstanceType<typeof PDFDocument>,
  runs: ResumeTextRun[],
  opts: {
    size: number;
    width: number;
    x: number;
    bullet?: boolean;
    align?: "left" | "center";
    color?: string;
  },
) {
  const cleaned = (runs || [])
    .map((r) => ({
      text: String(r.text || "").replace(/^\u2022\s*/, ""),
      bold: !!r.bold,
    }))
    .filter((r, i, arr) => r.text.length > 0 || i === arr.length - 1);

  if (!cleaned.length) {
    pdf.moveDown(0.1);
    return;
  }

  if (opts.bullet && cleaned[0]) {
    cleaned[0] = {
      ...cleaned[0],
      text: `• ${cleaned[0].text.replace(/^[-*·]\s+/, "")}`,
    };
  }

  const color = opts.color || "#111827";
  for (let i = 0; i < cleaned.length; i++) {
    const run = cleaned[i];
    const last = i === cleaned.length - 1;
    pdf.font(run.bold ? "Helvetica-Bold" : "Helvetica").fontSize(opts.size);
    pdf.fillColor(color);
    if (i === 0) {
      pdf.text(run.text || " ", opts.x, pdf.y, {
        width: opts.width,
        align: opts.align || "left",
        continued: !last,
        lineGap: 1.5,
      });
    } else {
      pdf.text(run.text || " ", {
        continued: !last,
        lineGap: 1.5,
      });
    }
  }
  pdf.moveDown(0.08);
}

/** Production PDF for structured resumes with section rules + bold ATS runs. */
export function renderStructuredPdfkit(
  doc: StructuredResume,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const pdf = new PDFDocument({
      size: "LETTER",
      margins: { top: 40, bottom: 40, left: 48, right: 48 },
      info: {
        Title: doc.title || "Resume",
        Author: "JobNester Resume Studio",
      },
    });
    const chunks: Buffer[] = [];
    pdf.on("data", (b) => chunks.push(b));
    pdf.on("end", () => resolve(Buffer.concat(chunks)));
    pdf.on("error", reject);

    const left = pdf.page.margins.left;
    const width =
      pdf.page.width - pdf.page.margins.left - pdf.page.margins.right;

    const drawSectionRule = () => {
      const y = pdf.y + 2;
      pdf
        .save()
        .moveTo(left, y)
        .lineTo(left + width, y)
        .lineWidth(1.1)
        .strokeColor("#111827")
        .stroke()
        .restore();
      pdf.moveDown(0.4);
    };

    if (doc.title?.trim()) {
      pdf
        .font("Helvetica-Bold")
        .fontSize(18)
        .fillColor("#0f172a")
        .text(doc.title.trim(), left, pdf.y, {
          width,
          align: "center",
          lineGap: 2,
        });
      pdf.moveDown(0.25);
    }

    for (const section of doc.sections || []) {
      const heading = (section.heading || "").trim();
      if (heading) {
        pdf.moveDown(0.45);
        pdf
          .font("Helvetica-Bold")
          .fontSize(10.5)
          .fillColor("#0f172a")
          .text(heading.toUpperCase(), left, pdf.y, {
            width,
            characterSpacing: 0.8,
          });
        drawSectionRule();
      }

      for (const line of section.lines || []) {
        const raw = lineText(line);
        const trimmed = raw.trim();
        if (!trimmed) {
          pdf.moveDown(0.06);
          continue;
        }
        if (SECTION.test(trimmed) && !heading) {
          pdf.moveDown(0.4);
          pdf
            .font("Helvetica-Bold")
            .fontSize(10.5)
            .fillColor("#0f172a")
            .text(trimmed.toUpperCase(), left, pdf.y, {
              width,
              characterSpacing: 0.8,
            });
          drawSectionRule();
          continue;
        }

        if (isBullet(trimmed)) {
          writeRichLine(pdf, line, {
            size: 10,
            width: width - 8,
            x: left + 4,
            bullet: true,
          });
          continue;
        }

        if (!heading && isContactish(trimmed) && trimmed.length < 180) {
          writeRichLine(pdf, line, {
            size: 9,
            width,
            x: left,
            align: "center",
            color: "#334155",
          });
          continue;
        }

        const looksLikeRole =
          /\b(20\d{2}|Present)\b/i.test(trimmed) && trimmed.length < 140;
        writeRichLine(pdf, line, {
          size: looksLikeRole ? 10.5 : 10,
          width,
          x: left,
          color: "#111827",
        });
      }
    }

    pdf.end();
  });
}
