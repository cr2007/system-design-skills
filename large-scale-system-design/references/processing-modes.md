# Processing modes

The first design decision for any action is when it gets processed and by whom. Everything else (workers, queues, streams, webhooks, notifications) follows from that choice. At scale it matters even more: whatever stays on the request path has to be fast at peak, for every user, all at once.

## The three modes

| Mode | What happens | Built with | Example |
|---|---|---|---|
| Sync | Processed during the request while the user waits | A normal request handler | Fetch a feed page; save a comment; check a permission |
| Async, internal | Recorded now, processed later by your own system | A worker fed by a queue, or consumers of an event stream | Transcode an upload; fan a post out to followers; update counters; send notifications |
| Async, external | Handed to a service you don't control, which reports back later | A call to their API, plus a webhook endpoint or a poller | A payment; a managed transcoding job; email and push delivery receipts |

"Later" doesn't have to mean a long time. Async work that finishes within a second or a minute is common and fine.

## How to choose

For each action, ask:

1. **Does the user need the result before they can continue?** If they do and it's quick, make it sync. If they need it but it's slow, make it async and show a status ("processing…") that the UI updates.
2. **How long can it take in the worst case?** Anything that might approach a request or function timeout should not be sync. Think about the largest realistic input (a 10-minute 4K upload) and the largest account (a creator with millions of followers), not the average.
3. **Does its cost grow with something other than the request?** Fan-out to followers, notifications to subscribers and counter updates grow with audience size. They belong in async work, even when they're usually small.
4. **Does a third party do the work?** Then it's async-external, even if the provider usually answers quickly.
5. **What happens when it fails?** A sync failure reaches the user, who can retry. An async failure is silent unless you build retries and make errors visible.
6. **What happens in a spike?** Sync work in a spike competes with every other request. Queued work can be spread over time, and low-priority work can wait.

## What each mode commits you to building

**Sync**
- Fast enough to stay well inside the timeout at peak, ideally served from caches
- A clear error for the user when it fails, and a degraded response where possible
- Efficient data access (`databases-and-pooling.md`, `caching-at-scale.md`)

**Async, internal**
- A record of the work (a queue item, a table row or an event)
- A trigger that wakes a worker, or a consumer reading a stream
- Claiming, so two workers never process the same item
- Capped retries, with a record of why items failed
- Idempotent processing, because retries and at-least-once delivery repeat items
- A way to tell the user: UI status, notification or email
- See `workers-and-queues.md` for jobs, and `event-streaming.md` when several consumers need the same events

**Async, external**
- The outbound call to the provider
- A webhook endpoint that verifies the sender, stores the event, acknowledges quickly and processes asynchronously; or a poller for providers without webhooks
- Tolerance of duplicate and out-of-order events
- Reconciliation for the webhook you will eventually miss (`webhooks.md`)

## Patterns that combine modes

- **Optimistic UI with an asynchronous write.** Tapping like updates the screen at once; the write goes through a queue or stream, and counts catch up within seconds. Use it where a rare lost update is acceptable.
- **Fire-and-forget events.** Views, watch progress and impressions are sent in batches from the device and never block the user. They feed counters, recommendations and analytics asynchronously.
- **Acknowledge now, publish later.** An upload returns at once with status "processing"; the video becomes visible when transcoding and checks finish.
- **Optimistic fast path plus an asynchronous source of truth.** Payments: the checkout redirect grants access straight away, and the webhook confirms it. Both run the same idempotent grant logic (`webhooks.md`).

## Classification table

Write the classification into the output like this:

| Action or event | Mode | Why |
|---|---|---|
| Open the app and load the feed | Sync | The user is waiting; served from precomputed candidates and caches |
| Upload a video | Sync for the upload session, then async-internal | Bytes go straight to object storage; transcoding takes seconds to minutes |
| Publish a post to followers | Async-internal | Fan-out cost grows with follower count |
| Like a video | Sync acknowledgement, async count update | Instant feedback; the count is eventually consistent |
| View and watch-progress events | Async-internal (event stream) | Billions a day; never one database write each |
| Notify subscribers of a new upload | Async-internal, then async-external | Fan-out through a queue, delivered by push and email providers |
| Subscribe to a premium plan | Async-external | The payment provider's webhook is the source of truth |
