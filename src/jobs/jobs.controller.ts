import { Body, Controller, Get, Param, Post, Query } from "@nestjs/common";
import { CreateJobDto } from "./dto/create-job.dto";
import { ListJobsDto } from "./dto/list-jobs.dto";
import { JobsService } from "./jobs.service";

@Controller()
export class JobsController {
  constructor(private readonly jobs: JobsService) {}

  // Create a new job
  @Post("jobs") create(@Body() dto: CreateJobDto) {
    return this.jobs.create(dto);
  }

  // List jobs with optional filters and pagination
  @Get("jobs") list(@Query() query: ListJobsDto) {
    return this.jobs.list(query);
  }

  // Get a specific job by ID
  @Get("jobs/:id") get(@Param("id") id: string) {
    return this.jobs.get(id);
  }

  // Cancel a specific job by ID
  @Post("jobs/:id/cancel") cancel(@Param("id") id: string) {
    return this.jobs.cancel(id);
  }

  // Retry a specific job by ID
  @Post("jobs/:id/retry") retry(@Param("id") id: string) {
    return this.jobs.retry(id);
  }

  // Health check 
  @Get("health") health() {
    return this.jobs.health();
  }
}
