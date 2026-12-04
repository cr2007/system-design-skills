# Workers, queues and crons

## What a worker is

A worker is the part of a system that handles one kind of work. When there's nothing to do, it waits. Workers doing the same job are interchangeable, so they scale horizontally: when there's too much work, add more workers rather than a more powerful one.

Before adding a queue, check that the work needs one: it runs longer than the request budget, must be retried after the user has gone, is paced by a rate-limited provider, fans out, comes in bursts the system can't absorb, would tie up request workers if done inline, or piles writes onto one hot key (`challenging-a-design.md`). A 3 ms insert doesn't need a queue.

## Two forms

| Form | Use when |
|---|---|
| An endpoint or function inside the existing app | Starting out; the work is light and each item is quick |
| A dedicated persistent service | Volume is high, items run long, or the work is heavy or specialized enough to slow the main app (transcoding large videos into several resolutions, transcription) |

Start with the first form. Move to the second when items get close to the function timeout, or when the work starts making the main app slower.

## The queue ladder

| Step | What | Move up when |
|---|---|---|
| 1 | A table in your existing database | Hand-rolled claiming, visibility timeouts and retries are getting complicated |
| 2 | A Postgres queue extension such as PGMQ (send; read with a visibility timeout; delete or archive) | You need many producers and subscribers, fan-out, messaging between services, dashboards, or more volume than the database should carry |
| 3 | Dedicated or managed queue software (SQS, RabbitMQ, a Redis-based queue, Cloudflare Queues) | The top of the ladder for jobs. When several consumers need the same events, use a log instead (`event-streaming.md`) |

Most products reach step 3 somewhere around stage 1 or 2 of the scaling ladder (`scaling-ladder.md`). A database table goes a long way: hundreds of thousands of items is fine when each one is quick to process. Long-running items break the table pattern; a high item count doesn't.

## Version 1: the database as a queue

1. The user's action inserts a row (pending status, timestamps, the data the job needs).
2. A trigger wakes the worker.
3. The worker claims some rows, processes them and marks them done.

The simplest version uses a boolean `processed` column. Use a status column instead: a boolean can't tell "waiting" from "in progress" from "failed", and claiming and retries need that difference.

```sql
CREATE TABLE jobs (
  id          bigserial   PRIMARY KEY,
  kind        text        NOT NULL,
  payload     jsonb       NOT NULL,
  status      text        NOT NULL DEFAULT 'pending',  -- pending | processing | done | failed
  attempts    int         NOT NULL DEFAULT 0,
  last_error  text,
  run_after   timestamptz NOT NULL DEFAULT now(),
  locked_at   timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX jobs_pending_idx ON jobs (run_after) WHERE status = 'pending';
```

### Claiming
Claiming stops two workers from taking the same item and running it twice. In Postgres, `FOR UPDATE SKIP LOCKED` lets concurrent workers each take different rows without waiting on one another:

```sql
UPDATE jobs
SET status = 'processing', locked_at = now(), attempts = attempts + 1, updated_at = now()
WHERE id IN (
  SELECT id FROM jobs
  WHERE status = 'pending' AND run_after <= now()
  ORDER BY created_at
  LIMIT 50
  FOR UPDATE SKIP LOCKED
)
RETURNING id, kind, payload, attempts;
```

A worker that crashes partway through leaves its items stuck in `processing`. Release stale claims on a schedule, using an interval longer than the slowest legitimate run:

```sql
UPDATE jobs
SET status = 'pending', locked_at = NULL, updated_at = now()
WHERE status = 'processing' AND locked_at < now() - interval '15 minutes';
```

### Retries
- On failure, record `last_error`, push `run_after` out with a backoff (1 minute, then 5, then 30, say) and set the status back to pending.
- After a maximum number of attempts, mark the item failed and make it visible through a log, an alert or an admin view. Some failures are bad input: mark those invalid rather than retrying them forever.
- Retries and stale-claim release can both run an item again, so make processing idempotent: check whether the effect already happened before doing it.

### Triggering
A cron is the simplest trigger. On a schedule (every minute or every five, say), it calls a `/process` endpoint or runs a script. Keep the cron simple: it only calls the endpoint, and the logic and database access stay in the app.

Flow: `/upload` → row inserted as pending → cron fires → `/process` → claim → work → done.

On serverless platforms, `/process` is itself subject to the function timeout. Claim a bounded batch on each call and leave the rest for the next run. Protect the endpoint as well (a secret header, or the platform's cron authentication) so the public can't trigger it.

As needs grow, other triggers become useful:
- **Enqueue, then invoke:** call the worker straight after inserting, and keep the cron as a safety net
- **Database notifications**, such as Postgres `LISTEN/NOTIFY`
- **A queue service that pushes** to the worker

## Telling the user

- **A UI status** that changes from "processing" to "ready". Often enough on its own
- **An in-app or push notification**
- **An email**, optionally with the result attached or linked. This is the common "export your data and we'll email it" pattern

Choose based on whether the user is likely to still be on the page when the work finishes.

## Worked example: video uploads

Large video uploads that need several resolutions and a transcript:
- `/upload` stores the file in object storage and inserts a job row. This part is sync and fast.
- A dedicated persistent worker service claims the jobs and transcodes them, because the work runs too long for functions.
- Transcription goes to an external provider, and its webhook marks the transcript as ready.
- The UI shows "processing" until every part is done, and an email goes out when the video is ready.

The full pipeline at scale (chunked parallel transcoding, packaging for adaptive streaming, CDN delivery, moderation) is in `media-pipelines.md`.

## Workers at scale

- **Autoscale on queue age or depth,** not CPU. The signal that matters is how long the oldest item has waited.
- **Separate queues by priority and by kind,** so a backlog of bulk work (re-encoding old videos) can't delay urgent work (a new upload).
- **Limit concurrency per tenant or per creator,** so one account uploading 5,000 files can't starve everyone else.
- **Make long jobs resumable.** Split them into steps with checkpoints, so a crash or a spot-instance reclaim loses one step, not the whole job.
- **Watch for poison items** that crash workers repeatedly: cap attempts and move them aside.
