import {
  ConflictException,
  Injectable,
  NotFoundException,
  Logger 
} from "@nestjs/common";
import { JobStatus, Prisma } from "@prisma/client";
import { CreateJobDto } from "./dto/create-job.dto";
import { ListJobsDto } from "./dto/list-jobs.dto";
import { PrismaService } from "../prisma/prisma.service";
import { QueueService } from "../queue/queue.service";
import { DEFAULT_PRIORITY } from "../queue/queue.constants";

@Injectable()
export class JobsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly queue: QueueService,
    private readonly logger = new Logger(JobsService.name)
  ) {}

  // Create a new job and enqueue it for processing
  async create(dto: CreateJobDto) {
    let job;
    const scheduledAt =
      dto.scheduledAt && dto.scheduledAt.getTime() > Date.now()
        ? dto.scheduledAt
        : null;

    try {
      job = await this.prisma.job.create({
        data: {
          type: dto.type,
          payload: dto.payload as Prisma.InputJsonValue,
          status: scheduledAt ? JobStatus.SCHEDULED : JobStatus.PENDING,
          priority: dto.priority ?? DEFAULT_PRIORITY,
          scheduledAt,
          idempotencyKey: dto.idempotencyKey,
        },
      });

      this.logger.log(`Created job ${job.id} of type ${job.type} with status ${job.status}`);
    } catch (error) {
      if (
        // Check for unique constraint violation on idempotencyKey
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002" &&
        dto.idempotencyKey
      ) {
        return this.prisma.job.findUniqueOrThrow({
          where: { idempotencyKey: dto.idempotencyKey },
        });
      }

      this.logger.error(`Failed to create job of type ${dto.type}`);

      throw error;
    }

    // If the job is scheduled for the future, we don't enqueue it yet
    try {
      await this.enqueue(
        job.id,
        job.type,
        job.priority,
        job.maxAttempts,
        scheduledAt,
      );

      this.logger.log(`Enqueued job ${job.id} of type ${job.type} with priority ${job.priority}`);
    } catch (error) { // If enqueueing fails, we mark the job as failed and log the error
      await this.prisma.job.update({
        where: { id: job.id },
        data: {
          status: JobStatus.FAILED,
          error: { message: "Failed to enqueue job" },
        },
      });

      this.logger.error(`Failed to enqueue job ${job.id} of type ${job.type}`);

      throw error;
    }

    return job;
  }

  // Get a specific job by ID, including its logs
  async get(id: string) {
    const job = await this.prisma.job.findUnique({
      where: { id },
      include: { logs: { orderBy: { createdAt: "asc" } } },
    });

    if (!job) throw new NotFoundException("Job not found - " + id);

    this.logger.log(`Retrieved job ${job.id} of type ${job.type} with status ${job.status}`);

    return job;
  }

  // List jobs with optional filters and pagination
  async list(query: ListJobsDto) {
    const where = { status: query.status, type: query.type };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.job.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.job.count({ where }),
    ]);

    return { items, total, page: query.page, limit: query.limit };
  }

  // Cancel a specific job by ID but only if it's pending or scheduled
  async cancel(id: string) {
    const updated = await this.prisma.job.updateMany({
      where: { id, status: { in: [JobStatus.PENDING, JobStatus.SCHEDULED] } },
      data: { status: JobStatus.CANCELLED, completedAt: new Date() },
    });

    if (!updated.count) {
      const existing = await this.prisma.job.findUnique({ where: { id } });

      if (!existing) throw new NotFoundException("Job not found - " + id);

      throw new ConflictException(
        `Job with status ${existing.status} cannot be cancelled`,
      );
    }

    const queueJob = await this.queue.queue.getJob(id);

    if (queueJob) await queueJob.remove().catch(() => undefined);

    this.logger.log(`Cancelled job ${id}`);

    return this.get(id);
  }

  // Retry a specific failed job by ID, resetting its status and re-enqueueing it
  async retry(id: string) {
    const updated = await this.prisma.job.updateMany({
      where: { id, status: JobStatus.FAILED },
      data: {
        status: JobStatus.PENDING,
        error: Prisma.DbNull,
        result: Prisma.DbNull,
        progress: 0,
        currentAttempts: 0,
        completedAt: null,
      },
    });

    if (!updated.count) {
      const existing = await this.prisma.job.findUnique({ where: { id } });

      if (!existing) throw new NotFoundException("Job not found - " + id);

      throw new ConflictException("Only failed jobs can be retried");
    }

    const job = await this.prisma.job.findUniqueOrThrow({ where: { id } });

    await this.queue.queue
      .getJob(id)
      .then((q) => q?.remove().catch(() => undefined));

    await this.enqueue(job.id, job.type, job.priority, job.maxAttempts, null);

    this.logger.log(`Retried job ${job.id} of type ${job.type} with priority ${job.priority}`);

    return this.get(id);
  }

  // Health check endpoint that returns the status of the job queue and counts of jobs in various states
  async health() {
    const [waiting, active, delayed, failed, completed] = await Promise.all([
      this.queue.queue.getWaitingCount(),
      this.queue.queue.getActiveCount(),
      this.queue.queue.getDelayedCount(),
      this.queue.queue.getFailedCount(),
      this.queue.queue.getCompletedCount(),
    ]);

    return {
      status: "ok",
      queue: { waiting, active, delayed, failed, completed },
    };
  }

  // Enqueue a job in the queue with the specified parameters, including delay for scheduled jobs
  private async enqueue(
    id: string,
    type: string,
    priority: number,
    attempts: number,
    scheduledAt: Date | null,
  ) {
    const delay = scheduledAt
      ? Math.max(0, scheduledAt.getTime() - Date.now())
      : 0;

    // Add the job to the queue with the specified parameters
    await this.queue.queue.add(
      type,
      { jobId: id },
      {
        jobId: id,
        priority: this.queue.toBullPriority(priority),
        delay,
        attempts,
        backoff: { type: "custom" },
        removeOnComplete: false,
        removeOnFail: false,
      },
    );

    this.logger.log(`Enqueued job ${id} of type ${type} with priority ${priority} and delay ${delay}ms`);
  }
}
