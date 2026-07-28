import { Module } from "@nestjs/common";
import { JobsController } from "../jobs/jobs.controller";
import { JobsService } from "../jobs/jobs.service";
import { PrismaService } from "../prisma/prisma.service";
import { QueueService } from "../queue/queue.service";

@Module({
  controllers: [JobsController],
  providers: [JobsService, PrismaService, QueueService],
})

export class AppModule {}
