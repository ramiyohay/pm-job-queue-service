# AI Tool Usage

## Tools I Used
ChatGPT was used for architecture review, scaffolding and edge-case discussion.

## What Helped Most
It helped enumerate cancellation/worker races and propose conditional database updates, and helped structure the Docker/NestJS/Prisma project.

## What I Had to Fix
AI suggestions that relied only on removing a BullMQ job were insufficient: a worker may claim it concurrently, so the database state transition is the safety mechanism. I also avoided a check-then-create idempotency flow and used a unique database constraint instead.

## What AI Struggled With
Queue and database state cannot be changed in one transaction. The implementation documents this limitation and identifies an outbox/reconciler as the production improvement.
