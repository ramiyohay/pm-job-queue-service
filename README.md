# Job Queue Service (Node.js / NestJS)

A distributed background job service implementing the supplied assignment with NestJS, PostgreSQL, Prisma, Redis and BullMQ.

## Run

```bash
cp .env.example .env
docker compose up --build
```

API: `http://localhost:3000`

## API examples

Create:
```bash
curl -X POST http://localhost:3000/jobs -H 'content-type: application/json' -d '{"type":"EMAIL","payload":{"to":"user@example.com"},"priority":8,"idempotencyKey":"welcome-1"}'
```

Scheduled:
```bash
curl -X POST http://localhost:3000/jobs -H 'content-type: application/json' -d '{"type":"REPORT","payload":{"name":"sales"},"scheduledAt":"2026-07-28T12:00:00.000Z"}'
```
Status: `GET /jobs/:id`  
List: `GET /jobs?status=PENDING&type=EMAIL`  
Cancel: `POST /jobs/:id/cancel`  
Retry: `POST /jobs/:id/retry`  
Health: `GET /health`

## POSTMAN
For testing, there are postman JSON files that can be imported and used.

## Architecture

PostgreSQL is the source of truth. BullMQ carries only `{ jobId }`. The API creates database state and enqueues work; a separate worker atomically claims eligible records before executing. Conditional database updates resolve cancellation/claim races. Worker leases and heartbeats prevent jobs remaining in `PROCESSING` forever.

## Tests

```bash
npm install
npx prisma generate
npm test
```

The included unit tests focus on meaningful service behavior. For full integration tests, run disposable PostgreSQL and Redis instances and test the API and worker together.
