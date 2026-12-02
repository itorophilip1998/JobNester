-- Resume Studio library + shareable drafts
CREATE TABLE "ResumeLibraryItem" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sourceUrl" TEXT NOT NULL DEFAULT '',
    "plainText" TEXT NOT NULL DEFAULT '',
    "structuredJson" JSONB NOT NULL,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ResumeLibraryItem_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "StudioDraft" (
    "id" TEXT NOT NULL,
    "libraryResumeId" TEXT,
    "name" TEXT NOT NULL,
    "jdUrl" TEXT NOT NULL DEFAULT '',
    "jdText" TEXT NOT NULL DEFAULT '',
    "boldTerms" JSONB NOT NULL,
    "plainText" TEXT NOT NULL,
    "structuredJson" JSONB NOT NULL,
    "shareToken" TEXT,
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StudioDraft_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ResumeLibraryItem_isDefault_idx" ON "ResumeLibraryItem"("isDefault");
CREATE UNIQUE INDEX "StudioDraft_shareToken_key" ON "StudioDraft"("shareToken");

ALTER TABLE "StudioDraft" ADD CONSTRAINT "StudioDraft_libraryResumeId_fkey" FOREIGN KEY ("libraryResumeId") REFERENCES "ResumeLibraryItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;
