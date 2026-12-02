ALTER TABLE "StudioDraft" ADD COLUMN "jobId" TEXT,
ADD COLUMN "batchItemKey" TEXT;

CREATE TABLE "StudioBatch" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "libraryResumeId" TEXT,
    "source" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "StudioBatchItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "batchId" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "posting" JSONB NOT NULL,
    "description" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "message" TEXT NOT NULL DEFAULT '',
    "revision" INTEGER NOT NULL DEFAULT 0,
    "draftId" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL
);

CREATE UNIQUE INDEX "StudioDraft_batchItemKey_key" ON "StudioDraft"("batchItemKey");
CREATE INDEX "StudioDraft_jobId_createdAt_idx" ON "StudioDraft"("jobId", "createdAt");
CREATE UNIQUE INDEX "StudioBatchItem_batchId_jobId_key" ON "StudioBatchItem"("batchId", "jobId");
CREATE INDEX "StudioBatchItem_jobId_status_idx" ON "StudioBatchItem"("jobId", "status");
CREATE INDEX "StudioBatchItem_status_updatedAt_idx" ON "StudioBatchItem"("status", "updatedAt");

ALTER TABLE "StudioDraft" ADD CONSTRAINT "StudioDraft_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "StudioBatch" ADD CONSTRAINT "StudioBatch_libraryResumeId_fkey" FOREIGN KEY ("libraryResumeId") REFERENCES "ResumeLibraryItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "StudioBatchItem" ADD CONSTRAINT "StudioBatchItem_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "StudioBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StudioBatchItem" ADD CONSTRAINT "StudioBatchItem_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StudioBatchItem" ADD CONSTRAINT "StudioBatchItem_draftId_fkey" FOREIGN KEY ("draftId") REFERENCES "StudioDraft"("id") ON DELETE SET NULL ON UPDATE CASCADE;
