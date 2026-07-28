CREATE TYPE "JobStatus" AS ENUM ('SCHEDULED','PENDING','PROCESSING','COMPLETED','FAILED','CANCELLED');
CREATE TYPE "JobType" AS ENUM ('EMAIL','WEBHOOK','REPORT','BATCH');
CREATE TABLE "Job" (
  "id" TEXT PRIMARY KEY,
  "type" "JobType" NOT NULL,
  "payload" JSONB NOT NULL,
  "status" "JobStatus" NOT NULL,
  "priority" INTEGER NOT NULL DEFAULT 5,
  "currentAttempts" INTEGER NOT NULL DEFAULT 0,
  "maxAttempts" INTEGER NOT NULL DEFAULT 3,
  "progress" INTEGER NOT NULL DEFAULT 0,
  "result" JSONB,
  "error" JSONB,
  "scheduledAt" TIMESTAMP(3),
  "startedAt" TIMESTAMP(3),
  "completedAt" TIMESTAMP(3),
  "workerId" TEXT,
  "heartbeatAt" TIMESTAMP(3),
  "leaseExpiresAt" TIMESTAMP(3),
  "idempotencyKey" TEXT UNIQUE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE TABLE "JobLog" (
  "id" TEXT PRIMARY KEY,
  "jobId" TEXT NOT NULL,
  "level" TEXT NOT NULL,
  "message" TEXT NOT NULL,
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "JobLog_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE CASCADE
);
CREATE INDEX "Job_status_type_idx" ON "Job"("status", "type");
CREATE INDEX "Job_status_priority_idx" ON "Job"("status", "priority");
CREATE INDEX "Job_leaseExpiresAt_idx" ON "Job"("leaseExpiresAt");
CREATE INDEX "JobLog_jobId_createdAt_idx" ON "JobLog"("jobId", "createdAt");
