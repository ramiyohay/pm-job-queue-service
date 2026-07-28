import { Injectable, OnModuleDestroy } from "@nestjs/common";
import { Queue } from "bullmq";
import IORedis from "ioredis";
import { JOB_QUEUE, MAX_PUBLIC_PRIORITY } from "./queue.constants";

@Injectable()
export class QueueService implements OnModuleDestroy {
  readonly connection = new IORedis({
    host: process.env.REDIS_HOST ?? "localhost",
    port: Number(process.env.REDIS_PORT ?? 6379),
    maxRetriesPerRequest: null,
  });

  readonly queue = new Queue(JOB_QUEUE, { connection: this.connection });

  // Convert a public priority (1-10) to a BullMQ priority (1-10, where 1 is highest)
  toBullPriority(priority: number): number {
    return MAX_PUBLIC_PRIORITY + 1 - priority;
  }

  async onModuleDestroy(): Promise<void> {
    await this.queue.close();
    await this.connection.quit();
  }
}
