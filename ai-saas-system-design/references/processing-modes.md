# Processing modes

The first design decision for any action is when it gets processed and by whom. In an AI product, most of the interesting actions involve a model call. A model call is slow (seconds to minutes), billed per token, rate-limited and sometimes unavailable, so the choice of mode matters even more than usual.

## The four modes

| Mode | What happens | Built with | AI examples |
|---|---|---|---|
| Sync | Processed during the request while the user waits briefly | A normal request handler | Classifying a support ticket, moderating a message, a short extraction. Only for calls that reliably finish within a few seconds |
| Sync, streamed | Processed during the request, with output sent as it's generated | A streaming handler (usually SSE) | Chat replies; drafting text the user watches appear |
| Async, internal | Recorded now, processed later by your own workers | A worker fed by a queue | Indexing uploaded documents, a long report, an agent run, bulk generation through your own model calls |
| Async, external | Handed to an outside service that reports back later | A call to their API, plus a webhook endpoint or a poller | Payments; transcription or image generation by a media API; a provider batch job you poll |

A streamed action is still a request. It's bound by the platform's request or function duration, and it holds resources while it runs. Streaming makes the wait bearable for the user, but it doesn't make long work fit.

## How to choose

For each action, ask:

1. **Does the user need to watch the result appear?** Then stream it. If they need a short structured result (a label, a yes or no), sync is fine as long as the call is fast.
2. **How long can it take in the worst case?** Account for the slowest model you might use, the largest input, reasoning time, tool calls and retries. Anything that might approach the function limit should be async, even when the user is waiting. Show them progress.
3. **How many model calls does it make?** A single call can be sync or streamed. A chain of calls (extract, then summarize, then email) or an agent loop belongs in a background job with step checkpoints.
4. **Does a third party do the work?** Then it's async-external, with a webhook or polling for the result.
5. **Can it wait hours?** Then a provider batch API may cut the cost roughly in half.
6. **What happens when the provider is rate-limiting you or is down?** On a sync path, the failure lands in front of the user. Queued work waits and retries instead. Spiky or bulk model work belongs in a queue.

## What each mode commits you to building

**Sync**
- A hard bound: a timeout below the platform limit, and an output-token cap
- A clear error for the user when it fails
- Efficient data access (`databases-and-pooling.md`)

**Sync, streamed**
- Everything in `streaming.md`: save the message before and after the stream, handle disconnects and the stop button, and handle errors partway through the stream
- No database connection held during the stream
- A worst-case duration inside the function limit

**Async, internal**
- A record of the work, a trigger, claiming, capped retries, idempotent processing, and a way to tell the user (`workers-and-queues.md`)
- Step checkpoints, concurrency within the provider's limits, fairness between tenants, and budget caps (`ai-jobs-and-agents.md`)

**Async, external**
- The outbound call to the provider
- A webhook endpoint that verifies the sender, stores the event, acknowledges quickly and processes asynchronously; or, for providers without webhooks, a poller
- Tolerance of duplicate and out-of-order events, plus reconciliation (`webhooks.md`)
- Often, an optimistic sync path as well (see below)

Every mode that calls a model goes through the gateway (`llm-gateway.md`) and records its usage (`usage-and-billing.md`).

## Hybrid patterns

- **Optimistic fast path plus an asynchronous source of truth.** Payments and credit purchases: the checkout redirect grants access straight away, and the webhook confirms it (`webhooks.md`).
- **Stream to the user, but generate in the background.** For long, valuable outputs, run the generation in a worker and stream it from there, so a disconnect doesn't lose the work (the resumable pattern in `streaming.md`).
- **Acknowledge now, work later.** The upload returns immediately with status "processing", indexing runs as a job, and the UI updates when it's ready.

## Classification table

Write the classification into the output like this:

| Action or event | Mode | Why |
|---|---|---|
| User sends a chat message | Sync, streamed | The user watches the reply; one model call plus retrieval |
| Classify an incoming ticket's priority | Sync | A small model with short output, done in about a second |
| Upload a 300-page PDF to the knowledge base | Async-internal | Extracting, chunking and embedding take minutes; the UI shows progress |
| Generate a 20-page market report | Async-internal | Several model calls that can exceed the function limit; emailed when ready |
| Re-summarize every customer account overnight | Async-external (batch API, polled) | Nobody is waiting, and batch pricing is about half |
| Stripe `checkout.session.completed` for a credit pack | Async-external | Source of truth for adding the credits |
