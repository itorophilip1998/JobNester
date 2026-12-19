import {
  BadRequestException,
  Controller,
  Get,
  Inject,
  Param,
  Post,
  Req,
  Res,
  UploadedFile,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import type { Request, Response } from "express";
import { db } from "../../common/prisma.js";
import {
  extractCv,
  isPlaceholderResumeText,
} from "../../documents/portfolio-import.js";
import { documentResponse } from "../../documents/document-response.js";
import {
  structuredDocumentHtml,
  structuredDocumentResponse,
} from "../../documents/structured-document.js";
import { uploadAsset } from "../assets/assets.js";
import {
  applyBoldTerms,
  structuredFromPlainText,
  type StructuredResume,
} from "@jobnester/core";
import { AppService } from "../workspace/workspace.service.js";

@Controller("api")
export class ResumesController {
  constructor(@Inject(AppService) private readonly workspace: AppService) {}

  @Post("resume/import")
  @UseInterceptors(
    FileInterceptor("file", {
      limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 0 },
      fileFilter(_req, file, cb) {
        cb(null, /\.(txt|pdf|docx)$/i.test(file.originalname));
      },
    }),
  )
  async import(@UploadedFile() file: Express.Multer.File) {
    return { text: await extractCv(file), reviewRequired: true };
  }

  @Post("resume-library/upload")
  @UseInterceptors(
    FileInterceptor("file", {
      limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 0 },
      fileFilter(_req, file, cb) {
        cb(null, /\.(txt|pdf|docx)$/i.test(file.originalname));
      },
    }),
  )
  async uploadLibrary(
    @UploadedFile() file: Express.Multer.File,
    @Req() req: Request,
  ) {
    if (!file) throw new BadRequestException("Choose a resume file to upload.");
    const text = await extractCv(file);
    if (text.trim().length < 40 || isPlaceholderResumeText(text))
      throw new BadRequestException(
        "Could not read a real resume from that file. Upload your original PDF/DOCX/TXT (not a previous JobNester tailored stub).",
      );
    const upload = await uploadAsset(file);
    const makeDefault =
      String(req.query.default || "") === "1" ||
      String(req.query.default || "") === "true";
    return this.workspace.action("resumeLibrary.create", {
      name: file.originalname || "Resume",
      sourceUrl: upload.url,
      plainText: text,
      makeDefault,
    });
  }

  @Get("resumes/:id/download")
  async download(
    @Param("id") id: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const r = await db.resume.findUniqueOrThrow({ where: { id } });
    await documentResponse(
      res,
      req.query.kind === "cover" ? r.coverLetter : r.content,
      String(req.query.format),
      r.name,
    );
  }

  private async studioDraftDoc(id: string) {
    const draft = await db.studioDraft.findUniqueOrThrow({ where: { id } });
    const structured = (draft.structuredJson ||
      structuredFromPlainText(draft.plainText)) as StructuredResume;
    const boldTerms = Array.isArray(draft.boldTerms)
      ? draft.boldTerms.map(String)
      : [];
    return {
      draft,
      doc: applyBoldTerms(structured, boldTerms),
    };
  }

  @Get("studio/drafts/:id/preview")
  async previewDraft(@Param("id") id: string, @Res() res: Response) {
    const { draft, doc } = await this.studioDraftDoc(id);
    const html = structuredDocumentHtml(draft.name, doc);
    res.setHeader("Cache-Control", "private, no-store");
    res.type("text/html; charset=utf-8").send(html);
  }

  @Get("studio/drafts/:id/download")
  async downloadDraft(
    @Param("id") id: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const { draft, doc } = await this.studioDraftDoc(id);
    await structuredDocumentResponse(
      res,
      doc,
      String(req.query.format || "pdf"),
      draft.name,
    );
  }

  @Get("public/studio/:token")
  async publicStudio(
    @Param("token") token: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const draft = await db.studioDraft.findFirst({
      where: { shareToken: token, publishedAt: { not: null } },
    });
    if (!draft) throw new BadRequestException("This resume link is invalid.");
    const structured = (draft.structuredJson ||
      structuredFromPlainText(draft.plainText)) as StructuredResume;
    const boldTerms = Array.isArray(draft.boldTerms)
      ? draft.boldTerms.map(String)
      : [];
    res.setHeader("Cache-Control", "public, max-age=120");
    await structuredDocumentResponse(
      res,
      applyBoldTerms(structured, boldTerms),
      String(req.query.format || "pdf"),
      draft.name,
    );
  }
}
