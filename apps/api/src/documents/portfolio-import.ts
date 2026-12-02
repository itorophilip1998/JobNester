import { BadRequestException } from "@nestjs/common";
import { PDFParse } from "pdf-parse";
import mammoth from "mammoth";
import { inspectDocx } from "./documents.js";

export async function extractCvFromBuffer(
  originalName: string,
  buffer: Buffer,
): Promise<string> {
  if (!buffer?.length || buffer.length > 5 * 1024 * 1024)
    throw new BadRequestException("Upload a PDF, DOCX, or TXT CV under 5 MB.");
  let text = "";
  try {
    if (/\.pdf$/i.test(originalName) || buffer.subarray(0, 5).toString() === "%PDF-") {
      if (buffer.subarray(0, 5).toString() !== "%PDF-") throw Error();
      const parser = new PDFParse({
        data: new Uint8Array(buffer),
        isEvalSupported: false,
      });
      try {
        text = (await parser.getText()).text;
      } finally {
        await parser.destroy();
      }
    } else if (/\.docx$/i.test(originalName)) {
      inspectDocx(buffer);
      text = (await mammoth.extractRawText({ buffer })).value;
    } else if (/\.txt$/i.test(originalName)) text = buffer.toString("utf8");
    else throw Error();
  } catch (e) {
    if (e instanceof BadRequestException) throw e;
    throw new BadRequestException(
      "Could not read this CV. Use a text-based PDF, DOCX, or TXT file.",
    );
  }
  if (text.trim().length < 20 || text.length > 100000)
    throw new BadRequestException(
      "CV must contain readable text between 20 and 100,000 characters.",
    );
  return text;
}

export async function extractCv(file: Express.Multer.File): Promise<string> {
  if (!file || file.size > 5 * 1024 * 1024)
    throw new BadRequestException("Upload a PDF, DOCX, or TXT CV under 5 MB.");
  return extractCvFromBuffer(file.originalname, file.buffer);
}

export function isPlaceholderResumeText(text: string) {
  const t = (text || "").trim();
  if (t.length < 80) return true;
  return /Imported master resume file|Re-upload a TXT\/PDF|Resume on file:/i.test(
    t,
  );
}
