# AI jobs, pipelines and agents

Background AI work follows the base pattern in `workers-and-queues.md`: a queue, a trigger, claiming, retries, and telling the user. It differs from ordinary jobs in five ways, and each one changes the design:

| Property | Consequence |
|---|---|
| Long: seconds to many minutes per step | Steps can exceed function limits. Split the work into steps, or use a persistent worker or a durable runner |
| Multi-step: extract, chunk, embed; or plan, call tools, answer | Track state per step, so a retry resumes rather than starting over |
| Expensive: every attempt costs tokens | Checkpoint the output of each step, cap retries, and set budget caps |
| Rate-limited: all tenants share the provider quota | Tie concurrency limits to the provider limit, and keep tenants fair |
| Non-deterministic: the same input can give different output | Validate each step's output, expect a retry to produce something different, and store what was produced |

## Step checkpoints

Model a multi-step job as a set of steps, each with its stored output:

```sql
CREATE TABLE job_steps (
  job_id      bigint      NOT NULL REFERENCES jobs(id),
  step        text        NOT NULL,                 -- e.g. 'extract', 'summarize', 'email'
  status      text        NOT NULL DEFAULT 'pending',
  output      jsonb,
  usage       jsonb,                                -- tokens and cost for this step
  attempts    int         NOT NULL DEFAULT 0,
  last_error  text,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (job_id, step)
);
```

When a job retries, skip the steps that are already done and reuse their output. A failure in the email step then doesn't pay for the summary a second time. Put large outputs (transcripts, documents) in object storage, and store a pointer to them.

## Durable execution engines

A hand-rolled step table is fine for two or three steps. As pipelines grow (more steps, waits, fan-out, per-step retries, schedules), a durable execution engine can do the bookkeeping: Inngest, Trigger.dev, Temporal, Restate, AWS Step Functions and similar tools. You write the job as ordinary code with named steps. The engine checkpoints each step's result, retries steps individually, supports sleeps and waiting for events (such as a webhook), and limits concurrency by key. Several of them run each step as a call to your existing serverless functions, so each step only has to fit inside the function limit.

This adds a rung to the queue ladder: a jobs table, then optionally a Postgres queue extension, then a durable execution engine or a managed queue. **The trigger to move up:** you find yourself writing your own step tracking, resume logic or per-tenant concurrency control.

## Concurrency and fairness

- **Set the concurrency of model-calling jobs from the provider's rate limit**, not from how many workers you can afford to run. Twenty parallel workers that keep getting 429s finish later than five that don't.
- **Keep tenants fair.** One customer's bulk import shouldn't starve everyone else. Claim jobs round-robin by tenant, cap concurrency per tenant (many engines support concurrency keys), or put bulk work on a lower-priority queue.
- **Put interactive work first.** Background jobs should yield when the gateway reports little quota headroom.

## Fan-out and fan-in

For jobs that process every page, chunk or row:
1. A parent job splits the work into child jobs, one per chunk or per batch of chunks.
2. The children run in parallel, under the concurrency cap.
3. Track completion, either with a counter on the parent that each child decrements atomically, or with a check for remaining children after each one finishes. The last child, or a final step, does the fan-in: assemble the result, mark it ready, notify the user.
4. Decide the partial-failure policy. Retry failed children; after the maximum attempts, either fail the parent or finish with gaps, and tell the user which.

## Provider batch APIs

Use the provider's batch API, where there is one, for bulk work nobody is waiting on: nightly enrichment, backfills, evaluation runs, re-summarizing a library. On Anthropic's and OpenAI's APIs, batched requests cost about half the normal price, and results arrive asynchronously. On Anthropic's API, most batches finish within an hour, with a 24-hour maximum. Check the provider's current terms.

This is async-external work, using polling instead of a webhook:
1. A job builds the batch, gives each request your own ID (`custom_id` on Anthropic's API), submits it, and stores the batch ID.
2. A cron polls the batch status. Most batch APIs don't send webhooks; use one if the provider offers it.
3. When the batch ends, read the results and apply each one idempotently, keyed by your ID. Results can come back in any order, and some requests may error or expire. Retry those on their own, or in the next batch.

Keep user-facing work off batch APIs. The turnaround window is an upper bound, not a promise.

## Agents

An agent is a model in a loop, choosing tools until it decides it's done. Treat each run as a long background job with extra guardrails:
- **Budget caps.** Set a maximum number of steps, a maximum token or cost budget, and a wall-clock limit for each run. Stop cleanly and report when a cap is hit. Runaway loops are the most expensive agent bug.
- **Save the transcript after every step** (messages, tool calls, tool results). A crash can then resume from the last step, the user can watch progress, and you have an audit trail.
- **Tools with side effects** (sending email, writing to a CRM, charging a card) need idempotency keys, so a retried step doesn't repeat the action. Anything irreversible or costly needs human approval.
- **Least privilege.** Each tool gets only the data and permissions that this tenant and this task need, enforced in the tool's code rather than in the prompt. Treat tool results as untrusted input, because they can carry prompt injection.
- **A timeout on every tool call.** Return tool errors to the model as errors; don't let them crash the run.
- **Cancellation.** The loop checks a flag between steps, and the stop button sets it.
- **Progress.** Write the current step and a short status to the job row; the UI polls it or subscribes to it (`streaming.md`).

**Where to run the loop:** as a durable job in your own infrastructure, or on a hosted agent runtime from a model provider (Anthropic's Managed Agents, for example, runs the loop plus a sandbox for tool execution). A hosted runtime saves you building the harness and the sandbox. Your app still owns tenant limits, metering and approvals.

Choose an agent only when the task truly needs open-ended, model-driven steps. A fixed pipeline of model calls (a workflow) is cheaper, faster and easier to test, and it covers most product features.

## Telling the user

Follow `workers-and-queues.md`, plus:
- Show progress for jobs that take minutes ("Transcribing… Summarizing… Sending").
- For long jobs, send an email or notification when they finish, because the user won't keep the tab open.
- When a job fails after its retries, say what failed and whether credits were refunded.
