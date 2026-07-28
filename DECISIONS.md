# Design Decisions

## 1. Job Pickup Strategy
**Approach chosen:** BullMQ atomic delivery plus a conditional PostgreSQL state transition from `PENDING/SCHEDULED` to `PROCESSING`.

**Why:** Redis coordinates delivery, while the database claim protects against duplicate messages, recovery races and accidental re-enqueueing.

**Trade-offs:** This is at-least-once execution infrastructure, not exactly-once side effects. Real handlers should also use domain-level idempotency.

## 2. Worker Crash Recovery
**Approach chosen:** Processing leases (`heartbeatAt`, `leaseExpiresAt`) renewed by the active worker. A periodic recovery scan resets expired jobs to `PENDING`, or `FAILED` when attempts are exhausted.

**What happens if worker crashes mid-job:** Heartbeats stop, the lease expires, and another worker can later claim the recovered job. The mock implementation relies on BullMQ stalled-job behavior to redeliver; a production version would add a dedicated requeue reconciler.

## 3. Priority Queue Implementation
**Approach chosen:** BullMQ priority. Public API priority is 1–10 where higher is more urgent; it is inverted internally because BullMQ treats lower numbers as higher priority.

## 4. Retry Backoff Strategy
**Approach chosen:** BullMQ custom backoff and database attempt tracking.

**Timing:** first retry nearly immediate, second after 30 seconds, third after 2 minutes. After `maxAttempts`, status becomes `FAILED`.

## 5. One Thing I Would Do Differently With More Time
Add an outbox/reconciliation process so database creation and Redis enqueueing are eventually atomic, plus integration tests using Testcontainers and cooperative cancellation for running batch jobs.

## 6. Canceling a job
For this task, we can only cancel PENDING jobs, meaning jobs that didn't start yet
