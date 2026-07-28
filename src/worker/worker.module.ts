import { Module } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { WorkerService } from "./worker.service";

@Module({ providers: [PrismaService, WorkerService] })

export class WorkerModule {}
