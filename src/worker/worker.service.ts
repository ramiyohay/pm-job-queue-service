import { Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { JobStatus, Prisma } from "@prisma/client";
import { Job, Worker } from "bullmq";
import { randomUUID } from "crypto";
import IORedis from "ioredis";
import { executeJob } from "../jobs/handlers/job-handlers";
import { PrismaService } from "../prisma/prisma.service";
import { JOB_QUEUE } from "../queue/queue.constants";

// Service responsible for processing jobs from the queue, managing leases, and handling job execution

@Injectable()
export class WorkerService implements OnModuleInit, OnModuleDestroy {
  private readonly workerId = randomUUID();
  private readonly connection = new IORedis({
    host: process.env.REDIS_HOST ?? "localhost",
    port: Number(process.env.REDIS_PORT ?? 6379),
    maxRetriesPerRequest: null,
  });

  private worker?: Worker;
  private recoveryTimer?: NodeJS.Timeout;

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit(): void {
    this.worker = new Worker(JOB_QUEUE, (job) => this.process(job), {
      connection: this.connection,
      concurrency: Number(process.env.WORKER_CONCURRENCY ?? 4),
      settings: {
        backoffStrategy: (attemptsMade) =>
          [0, 30_000, 120_000][attemptsMade - 1] ?? 120_000,
      },
    });

    this.recoveryTimer = setInterval(
      () => void this.recoverExpiredLeases(),
      10_000,
    );
  }

  // Process a job from the queue, updating its status and handling progress reporting
  private async process(
    queueJob: Job<{ jobId: string }>,
  ): Promise<Record<string, unknown> | void> {
    const leaseMs = Number(process.env.LEASE_SECONDS ?? 30) * 1000;
    const now = new Date();
    const claim = await this.prisma.job.updateMany({
      where: {
        id: queueJob.data.jobId,
        status: { in: [JobStatus.PENDING, JobStatus.SCHEDULED] },
      },
      data: {
        status: JobStatus.PROCESSING,
        currentAttempts: { increment: 1 },
        startedAt: now,
        workerId: this.workerId,
        heartbeatAt: now,
        leaseExpiresAt: new Date(now.getTime() + leaseMs),
      },
    });

    if (!claim.count) return;

    const heartbeat = setInterval(
      () => void this.extendLease(queueJob.data.jobId, leaseMs),
      Math.max(1000, Math.floor(leaseMs / 3)),
    );

    try {
      const dbJob = await this.prisma.job.findUniqueOrThrow({
        where: { id: queueJob.data.jobId },
      });

      await this.log(dbJob.id, "info", "Job processing started", {
        attempt: dbJob.currentAttempts,
      });

      const result = await executeJob(
        dbJob.type,
        dbJob.payload,
        async (progress) => {
          await this.prisma.job.updateMany({
            where: {
              id: dbJob.id,
              status: JobStatus.PROCESSING,
              workerId: this.workerId,
            },
            data: { progress },
          });

          await queueJob.updateProgress(progress);
        },
      );

      await this.prisma.job.updateMany({
        where: {
          id: dbJob.id,
          status: JobStatus.PROCESSING,
          workerId: this.workerId,
        },
        data: {
          status: JobStatus.COMPLETED,
          progress: 100,
          result: result as Prisma.InputJsonValue,
          completedAt: new Date(),
          leaseExpiresAt: null,
        },
      });
      
      await this.log(dbJob.id, "info", "Job completed", result);
      
      return result;
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Unknown worker error";

      const current = await this.prisma.job.findUniqueOrThrow({
        where: { id: queueJob.data.jobId },
      });

      const finalAttempt = current.currentAttempts >= current.maxAttempts;
      
      await this.prisma.job.updateMany({
        where: {
          id: current.id,
          status: JobStatus.PROCESSING,
          workerId: this.workerId,
        },
        data: {
          status: finalAttempt ? JobStatus.FAILED : JobStatus.PENDING,
          error: { message, attempt: current.currentAttempts },
          completedAt: finalAttempt ? new Date() : null,
          workerId: null,
          heartbeatAt: null,
          leaseExpiresAt: null,
        },
      });
      
      await this.log(current.id, "error", message, { finalAttempt });

      throw error;
    } finally {
      clearInterval(heartbeat);
    }
  }

  // Extend the lease for a job that is currently being processed by this worker
  private async extendLease(jobId: string, leaseMs: number) {
    const now = new Date();

    await this.prisma.job.updateMany({
      where: {
        id: jobId,
        status: JobStatus.PROCESSING,
        workerId: this.workerId,
      },
      data: {
        heartbeatAt: now,
        leaseExpiresAt: new Date(now.getTime() + leaseMs),
      },
    });
  }

  // Recover jobs that have been processing for too long and are likely abandoned by a worker
  private async recoverExpiredLeases() {
    const expired = await this.prisma.job.findMany({
      where: {
        status: JobStatus.PROCESSING,
        leaseExpiresAt: { lt: new Date() },
      },
      take: 100,
    });

    for (const job of expired) {
      await this.prisma.job.updateMany({
        where: {
          id: job.id,
          status: JobStatus.PROCESSING,
          leaseExpiresAt: { lt: new Date() },
        },
        data: {
          status:
            job.currentAttempts >= job.maxAttempts
              ? JobStatus.FAILED
              : JobStatus.PENDING,
          workerId: null,
          heartbeatAt: null,
          leaseExpiresAt: null,
        },
      });

      await this.log(job.id, "warning", "Expired worker lease recovered");
    }
  }

  private log(
    jobId: string,
    level: string,
    message: string,
    metadata?: unknown,
  ) {
    return this.prisma.jobLog.create({
      data: {
        jobId,
        level,
        message,
        metadata: metadata as Prisma.InputJsonValue | undefined,
      },
    });
  }

  async onModuleDestroy(): Promise<void> {
    if (this.recoveryTimer) clearInterval(this.recoveryTimer);

    await this.worker?.close();
    await this.connection.quit();
  }
}
