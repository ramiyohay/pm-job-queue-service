import { ConflictException, NotFoundException } from "@nestjs/common";
import { JobStatus, JobType, Prisma } from "@prisma/client";
import { JobsService } from "../src/jobs/jobs.service";

const baseJob = {
  id: "job-1",
  type: JobType.EMAIL,
  payload: { to: "a@b.com" },
  status: JobStatus.PENDING,
  priority: 5,
  currentAttempts: 0,
  maxAttempts: 3,
  progress: 0,
  result: null,
  error: null,
  scheduledAt: null,
  startedAt: null,
  completedAt: null,
  workerId: null,
  heartbeatAt: null,
  leaseExpiresAt: null,
  idempotencyKey: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

function setup() {
  const prisma: any = {
    job: {
      create: jest.fn().mockResolvedValue(baseJob),
      findUnique: jest.fn().mockResolvedValue(baseJob),
      findUniqueOrThrow: jest.fn().mockResolvedValue(baseJob),
      findMany: jest.fn().mockResolvedValue([baseJob]),
      count: jest.fn().mockResolvedValue(1),
      update: jest.fn().mockResolvedValue(baseJob),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    $transaction: jest.fn((ops) => Promise.all(ops)),
  };

  const bullJob = { remove: jest.fn().mockResolvedValue(undefined) };
  const queue: any = {
    toBullPriority: jest.fn((p) => 11 - p),
    queue: {
      add: jest.fn().mockResolvedValue(undefined),
      getJob: jest.fn().mockResolvedValue(bullJob),
      getWaitingCount: jest.fn().mockResolvedValue(1),
      getActiveCount: jest.fn().mockResolvedValue(2),
      getDelayedCount: jest.fn().mockResolvedValue(3),
      getFailedCount: jest.fn().mockResolvedValue(4),
      getCompletedCount: jest.fn().mockResolvedValue(5),
    },
  };

  return { service: new JobsService(prisma, queue), prisma, queue, bullJob };
}

describe("JobsService", () => {
  it("submits a job and places only its id in BullMQ", async () => {
    const { service, queue } = setup();
    await service.create({
      type: JobType.EMAIL,
      payload: { to: "a@b.com" },
      priority: 8,
    });

    expect(queue.queue.add).toHaveBeenCalledWith(
      JobType.EMAIL,
      { jobId: "job-1" },
      expect.objectContaining({ jobId: "job-1", priority: 6 }),
    );
  });

  it("returns the existing job when an idempotency unique constraint wins the race", async () => {
    const { service, prisma, queue } = setup();
    prisma.job.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError("duplicate", {
        code: "P2002",
        clientVersion: "test",
      }),
    );

    const existing = { ...baseJob, idempotencyKey: "same-key" };

    prisma.job.findUniqueOrThrow.mockResolvedValue(existing);

    const result = await service.create({
      type: JobType.EMAIL,
      payload: {},
      idempotencyKey: "same-key",
    });

    expect(result).toBe(existing);
    expect(queue.queue.add).not.toHaveBeenCalled();
  });

  it("cancels a pending job and removes its queue entry", async () => {
    const { service, prisma, bullJob } = setup();
    const result = await service.cancel("job-1");
    expect(prisma.job.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: { in: [JobStatus.PENDING, JobStatus.SCHEDULED] },
        }),
      }),
    );

    expect(bullJob.remove).toHaveBeenCalled();
    expect(result.id).toBe("job-1");
  });

  it("rejects cancellation after processing has started", async () => {
    const { service, prisma } = setup();

    prisma.job.updateMany.mockResolvedValue({ count: 0 });
    prisma.job.findUnique.mockResolvedValue({
      ...baseJob,
      status: JobStatus.PROCESSING,
    });

    await expect(service.cancel("job-1")).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it("returns not found for an unknown job", async () => {
    const { service, prisma } = setup();

    prisma.job.findUnique.mockResolvedValue(null);

    await expect(service.get("missing")).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it("manually retries only a failed job", async () => {
    const { service, prisma, queue } = setup();

    prisma.job.findUniqueOrThrow.mockResolvedValue({
      ...baseJob,
      status: JobStatus.PENDING,
    });

    await service.retry("job-1");
    expect(prisma.job.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "job-1", status: JobStatus.FAILED },
      }),
    );

    expect(queue.queue.add).toHaveBeenCalled();
  });

  it("lists jobs with status and type filters", async () => {
    const { service, prisma } = setup();
    const result = await service.list({
      status: JobStatus.PENDING,
      type: JobType.EMAIL,
      page: 1,
      limit: 20,
    });

    expect(prisma.job.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { status: JobStatus.PENDING, type: JobType.EMAIL },
      }),
    );

    expect(result.total).toBe(1);
  });

  it("returns queue health statistics", async () => {
    const { service } = setup();
    
    await expect(service.health()).resolves.toEqual({
      status: "ok",
      queue: { waiting: 1, active: 2, delayed: 3, failed: 4, completed: 5 },
    });
  });
});
