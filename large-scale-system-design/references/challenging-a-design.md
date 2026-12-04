# Challenging a design

A system design guide can easily turn into a shopping list: a cache because systems have caches, a queue because systems have queues. The test of a design is what it can leave out. Every component beyond the baseline has to earn its place with a stated reason: the assumption it rests on, and the measurement or condition that would make it unnecessary.

Use this file in three situations:
- **Challenge mode:** the user hands you a design (theirs or one you proposed earlier) and asks what can go, often with a latency target and a traffic pattern.
- **Your own designs:** run the test on every design before writing it up (workflow step 12), and list what you left out.
- **Decide mode:** "do we need a cache?", "do we need a queue?" questions.

When the user asks about particular components, answer for each of them, baseline or not. If they ask which assumption would make the CDN unnecessary, give the threshold below which it would be, even when that's far below today's traffic ("under about 1 TB of images a month, the origin could serve them"), rather than "needed regardless".

## The baseline

Without having to justify them, every design gets the stage-0 list from `scaling-ladder.md`:
- One app (a modular monolith) on a managed platform or serverless functions
- One managed relational database with backups and pooled connections
- Object storage for files
- A CDN in front of static assets and media
- A jobs table for background work
- Managed services for what isn't the product: auth, payments, email, push, video encoding

Redundancy across availability zones comes with most managed services for little extra and belongs from stage 1. Anything else has to earn its place: a shared cache, a message broker, an event stream, read replicas, shards, extra services, extra regions, a search cluster, a self-managed orchestrator. So do the baseline parts the product doesn't need. A product with no files needs no object storage.

## Which load to test against

Test against two loads, and say which one each verdict uses:
- **Today's peak,** or the launch peak for a new product
- **The peak at the next stage,** the one the design is placed for in step 2

Keep what today's peak needs. For something only the next stage needs, build it now only if it's a cheap seam or hard to retrofit (an outbox, unique IDs, impression logging), and say so. Otherwise put it in the roadmap with its trigger.

## The necessity test

For each component beyond the baseline, write one row:

| Question | Example answer for a Redis cache |
|---|---|
| What job does it do? | Keeps page reads off the database |
| Which kind of job is that? | Latency, capacity, skew, cost, protecting a dependency, decoupling, failure isolation, or a function nothing else provides |
| What assumption does it rest on? | The database can't serve 3,000 page reads a second at peak (12,000 queries) and stay inside its latency budget |
| Do the numbers support that assumption? | Measured in a load test: 4 indexed queries per page at about 0.3 ms of database CPU each, so about 3.6 CPU-seconds a second: under 25% of a 16-vCPU primary |
| Verdict | Keep, cut, defer (with a trigger), or replace with something smaller |
| Flip point | The measurement that would reverse the verdict: "cache once peak page rate × database time per page would pass about 60% of the largest primary you'd run (plus replicas), or a cache costs less than that extra database capacity" |
| What does it cost to keep? | Invalidation bugs, stale reads, a cold-start failure mode, one more system to monitor and pay for |

**State the assumption as a number when the job is latency, capacity, skew or cost.** When the job is functional, state the observable condition instead: a live feature is scheduled, events must be replayable, data must stay in one country, two teams block each other's releases. Don't invent a number and present it as fact, and don't drop a number the decision needs either: when a figure is an estimate (a price, a hit rate, a growth rate), state it as an assumption, give a range, and say which measurement would settle it. If you can state the reason neither as a number nor as a condition, the component has no stated reason to exist: cut it.

Keep the job types apart. A cache that isn't needed for latency can still be needed for capacity, for a hot key, or for cost. Remove a component only after every job it does has been checked.

**Database time is not CPU time.** Query latency and `pg_stat_statements` mean execution time include I/O and lock waits, so multiplying them by query rate overstates CPU. Use that product as an upper bound for a first check, and confirm CPU in a load test.

## Latency budgets

Start from the target and work inwards:
1. Take the end-to-end target for each main path, at a percentile (p95 or p99), and say where it's measured: at the client, or at the server.
2. Subtract what you don't control: the network to the user, TLS, the client's own work.
3. Split what's left across the steps on the path. Sequential steps add up. Parallel steps cost the slowest of them.
4. Compare each step's budget with its measured or estimated latency **at peak load, queueing included.**

Two traps:
- **Percentiles don't add.** When every step's latency is smooth, summing each step's p95 usually overstates the end-to-end p95. When steps have a rare slow mode that hits fewer than 5% of calls (a cache miss, a retry, a garbage-collection pause), the sum can understate it badly. A cache with a 97% hit rate has the hit latency as its p95, yet misses still land in the end-to-end tail. Across several steps, the chance of hitting at least one slow mode is 1 − (1 − p₁)(1 − p₂)…; if that passes 5%, the end-to-end p95 includes a slow step. Check the slow modes, or measure the end-to-end percentile in a load test.
- **Fan-out amplifies the tail.** A request that waits for 10 parallel calls is slow whenever any one of them is slow. If each call exceeds its own p99 1% of the time, about 10% of requests (1 − 0.99¹⁰) hit at least one slow call. Wide fan-out needs tighter per-call targets, hedged requests, or fewer calls.

If a store's latency fits the budget at peak with headroom, nothing in front of it is needed for latency. Check capacity next.

## Utilization and latency

Waiting time grows sharply as a resource fills up. For a single server with random arrivals (the M/M/1 queueing model), the average time per request is the service time ÷ (1 − utilization):

| Utilization | Time per request, as a multiple of service time |
|---|---|
| 50% | 2× |
| 70% | About 3.3× |
| 80% | 5× |
| 90% | 10× |

These multiples fit single-threaded resources closely: one hot row, one partition, one worker, one Redis node. They apply to the time the resource itself spends on each request, not to network round trips. A hot row held for 2 ms per update averages about 20 ms per update at 90% busy; a worker whose jobs take 0.5 seconds averages about 5 seconds per job. Many-core databases and pools of instances hold up much better until close to saturation, then degrade just as sharply. So the usual reason a cache becomes necessary is that peak load would push the database towards saturation, not that a single query is slow. Plan for peak utilization of about 50 to 70%, treat the table as a rule of thumb, and let a load test decide.

## When a cache earns its place

Any one of these is enough:
1. **Latency:** the store's latency at peak, queueing included, exceeds the step's budget, and query and index fixes can't close the gap.
2. **Capacity:** after the cheaper moves (query fixes, a bigger instance, read replicas), peak reads would still push the store past about 60 to 70% utilization; or a cache costs less than those moves.
3. **Skew:** one key (a viral item, a celebrity profile) takes more traffic than one partition, row or node can serve (`caching-at-scale.md`).
4. **Cost:** reads are billed per request (DynamoDB read units, a paid third-party API), and the cache is cheaper.
5. **A slow or rate-limited dependency:** an external API with quotas or seconds of latency.
6. **Degradation:** serving a stale copy while the source is down is a deliberate part of the failure plan.

It's unnecessary when none of these holds. Common signs:
- Peak reads leave the store in the flat part of the utilization curve, and the working set fits in its memory. The buffer pool already is a cache: an in-memory index lookup costs about as much as a network round trip to Redis.
- Responses are public and identical for every user. A short TTL at the CDN does the job with no shared cache to run, and also keeps the load off your app servers.
- Reuse is low: each key is read a few times before it changes, so the hit ratio would be poor.
- The data must be read fresh anyway: balances, inventory at checkout, permissions just changed.

Cheaper moves, smallest first:
1. An index or query fix
2. HTTP caching at the CDN, for public responses
3. An in-process cache with a short TTL and request coalescing. This needs long-lived app instances: serverless functions have no in-memory cache you can depend on (`hosting.md`)
4. A bigger database instance
5. A read replica
6. A shared cache

`data-partitioning-and-replication.md` gives the same order for a read-loaded database.

## When a queue earns its place

Any one of these is enough:
1. **Duration:** the work can take longer than the request's budget or the platform's timeout. Judge by the worst realistic case, not the average.
2. **Retry independence:** the work must eventually succeed even if the user leaves or a dependency is down for minutes (sending email and push, calling a flaky provider).
3. **A rate-limited downstream:** a provider caps calls per second, so the work has to be paced.
4. **Fan-out:** the cost grows with something other than the request (followers, subscribers, recipients).
5. **Bursts the system can't absorb:** arrivals exceed processing capacity for a while, the work can wait, and buying peak capacity costs more than waiting. Backlog = (arrival rate − processing rate) × burst length; drain time = backlog ÷ spare processing capacity. If the drain time is longer than users will tolerate, a queue only delays the problem.
6. **Isolation:** slow or failure-prone work would otherwise tie up request workers or connections.
7. **Write skew:** many writes hit one key (views or likes on a viral item), and buffering and aggregating them protects a hot row (`data-partitioning-and-replication.md`, "Counters at scale").

It's unnecessary when none of these holds: the work finishes well inside the budget at p99, the user needs the result now, a failure can go back to the user to retry, and peak arrivals stay well below capacity. An insert that takes 3 ms doesn't need a queue at 200 writes a second. Putting one there makes users wait to see their own write, and adds poison messages, dead-letter handling, idempotency and status UI.

Even when async work is justified, start with the smallest queue: a jobs table (`workers-and-queues.md`). A managed queue (SQS and similar) earns its place on its own reasons: a provider or storage service delivers its events to a queue rather than to your database, several producers or consumers need it, or the volume is more than the database should carry.

## Other components

| Component | Earns its place when | Unnecessary when |
|---|---|---|
| Event stream (Kafka, Kinesis) | Several independent consumers need the same events, and polling an outbox table puts noticeable load on the database; events must be replayable (to rebuild counters, indexes or training data); or event volume outgrows a queue (`event-streaming.md`) | One consumer reads the events (batch them to the warehouse), or an outbox table polled by a worker is enough |
| Read replicas | Reads push the primary past about 60 to 70% CPU at peak after query fixes and a bigger instance; reporting queries disturb the app; or a standby in another zone is needed for failover (managed databases often bundle this) | The primary has headroom at peak and failover is covered; replica lag would also confuse users right after they write |
| Shards | Writes or data size outgrow the largest sensible instance, or restores exceed the recovery-time target | Query fixes, a bigger instance and archiving still have room |
| Separate services | A part's load needs different scaling or hardware (its peak CPU or memory differs from the rest several-fold, as with transcoding or a real-time gateway), it fails in ways that would take the rest down, or teams block each other's releases | Load is uniform, failures are contained, and one team owns the code |
| Search cluster | Search latency or relevance misses its target on the database's full-text search, or search takes a large share of database CPU (the example design's roadmap uses about 20%) | Database full-text search meets the target |
| Multiple regions | Distant users miss the latency SLO after CDN caching, or the recovery-time target is shorter than a restore from backup takes | Zones plus backups in another region meet the targets |

`scaling-ladder.md` has numeric triggers for most of these.

## Don't over-correct

Removing things is not the goal. The goal is that whatever stays is there for a stated reason. A challenge also checks the opposite direction:
- **What the numbers demand that the design lacks:** pre-scaling before a spike that arrives faster than autoscaling reacts, request coalescing in front of the origin, a CDN for public responses, rate limits, a backlog alarm.
- **Jobs that only look optional:** media processing is async because of its duration, not its scale; payment webhooks need the store-then-process pattern at any volume.
- **Cheap seams:** stateless app servers, unique IDs, idempotency keys and an outbox cost little now and are hard to retrofit (`scaling-ladder.md`).
- **Defects found on the way:** a challenge often turns up problems that aren't about leaving things out, such as a data leak, a missing idempotency key or a timeout longer than the platform allows. Report them first, ranked by severity.

A component you cut today may return later. Give it a trigger, so the team knows what to watch.

## Worked example: a creator-subscription app

**The proposal:** an API in containers; a Postgres primary with 8 vCPUs; a Redis cluster holding each user's rendered home page; SQS between the API and the database for comment writes; a separate notifications service; Kafka for analytics, with one consumer that loads the warehouse.

**The target and the traffic:** p95 below 200 ms at the server for the home page. 3 million daily users. The evening peak ramps up over an hour to about 3,000 home-page requests a second, with no sharp spikes. Comments peak at about 150 a second. Each home page runs 6 queries; a load test measured about 0.4 ms of database CPU per query.

**Latency budget:** 6 indexed queries at a few milliseconds each fit easily inside 200 ms. Latency alone doesn't justify a cache. Capacity might.

**Capacity:** 3,000 pages × 6 queries × 0.4 ms is about 7.2 CPU-seconds a second: 90% of the primary at peak, deep in the steep part of the curve. Something has to change before the evening peak, but the cheaper moves come first. In order of cost: rewrite the 6 queries as one indexed query of about 1 ms (about 3 CPU-seconds a second, under 40% of this primary); move to a 16-vCPU primary (about 45%); add a read replica for home-page reads.

| Component | Assumption it rests on | Holds? | Verdict |
|---|---|---|---|
| Redis cluster of rendered home pages | The primary can't serve peak home-page reads | Only on today's queries and instance. After the query rewrite it runs under 40%. Whole pages are also personal, and each is read only a few times before a new post changes it, so the hit ratio would be poor | Cut. Rewrite the queries first, and resize if needed. Flip point: if the primary still passes about 60% at peak after the rewrite, a bigger instance and a read replica, or if a cache of shared objects costs less than the replica, cache the shared objects (posts, creator profiles), which millions of pages reuse, and assemble pages from them |
| SQS for comment writes | The database can't take comment writes synchronously | No. 150 inserts a second at a few milliseconds each | Cut. Write synchronously, so users see their comment at once. Flip point: writes approach the primary's limit, or posting gains slow work such as an external moderation call |
| Notifications service | Notifications scale or fail differently from the API | Partly. Sending is slow and calls providers, so it's async; its volume doesn't need its own service | Keep the work async in a jobs table inside the monolith. Trigger to split: notification workers need different scaling, or their deploys disrupt the API |
| Kafka | Several consumers need the same events | No. One consumer loads the warehouse | Replace with batched loads through a managed delivery service. Trigger: more consumers that need the same events, or a need to replay |

**What the numbers demand that the design lacks:** the query rewrite becomes the critical piece, so load-test it at production data sizes before the next evening peak. The 90% figure also shows the primary had no headroom for growth: alarm on peak CPU above 60%, so the next move starts before users notice.

**The assumptions to measure first:** database CPU per home page after the rewrite, at production data sizes; and, if a cache comes back, how often a post object is reused before it changes.

## Presenting a challenge

Use output template F in `output-formats.md`. Lead with the verdict and the one or two assumptions everything hinges on. Give every component a row, kept or not, with a flip point. Show the arithmetic, and end with what to measure first, since a challenge is only as good as the numbers it uses.
