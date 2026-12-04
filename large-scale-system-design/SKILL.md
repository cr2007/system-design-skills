---
name: large-scale-system-design
description: Design, estimate, review, challenge and troubleshoot architecture for apps that must grow from launch to millions of users, like TikTok, YouTube, Netflix, Instagram, Twitter or WhatsApp, with video, feeds, recommendations, chat, live features and notifications. Works along a scaling ladder - start with the simplest system that works, change each part when a measured signal says so, and make every component justify itself. Covers capacity estimates, latency budgets, sync vs async processing, hosting, queues, replicas, sharding and IDs, caching and hot keys, Kafka-style streams, transcoding, adaptive bitrate and CDNs, feed fan-out and ranking, WebSockets, webhooks, resilience, multi-region and SLOs. Use it whenever the user asks how to build or scale an app like these, asks a system design interview question, needs capacity numbers, hits scale limits (hot keys, replica lag, a viral spike), or asks whether a design really needs a cache, queue or service, even if they never say system design.
---

# Large-Scale System Design

Design, estimate, review, challenge and troubleshoot systems that have to grow from a first launch to millions of users. The method has two halves. The first is the foundation every app needs: how each action is processed, where each service runs, how background work and the database cope, and how outside services report back. The second is what changes as the numbers grow: capacity estimates, replicas and shards, caches and hot keys, event streams, media delivery, feeds and recommendations, real-time connections, and running across regions. A scaling ladder ties the two together, so each design fits the stage the product is at and says what comes next. Every component has to earn its place with a stated assumption (a number where the job is load, latency or cost), and every design says what it left out.

## Scope

This skill covers consumer platforms and other high-traffic apps: short video and video on demand, social feeds, messaging and live features, and the payments, notifications and analytics around them. It works the same way for a startup's first version and for an interview answer about YouTube. Only the stage on the ladder changes.

Outside the method (flag these, use general knowledge, and say so): training the recommendation models themselves (the skill covers the system around them), codec engineering, DRM licensing, legal and compliance rules (content moderation law, data residency, children's privacy), building your own data centers, and CI/CD. For AI products (model calls, retrieval, agents, token billing), use the `ai-saas-system-design` skill when it's available. This skill handles the scale questions around such products.

Be honest about what a design can do. No document turns a product into YouTube. Those systems grew over many years with large teams, and each part was rebuilt when the old one hit a limit. A good design gets the current stage right, avoids choices that block the next one, and names the signal that says it's time to move.

## Choose the mode

| The user... | Mode | Output template |
|---|---|---|
| is building something new, or asks "design X" for a real product | Design | A: design doc |
| wants numbers: requests per second, storage, bandwidth, servers, cost drivers | Estimate | A's estimate sections on their own, or D |
| has something slow, falling over, or melting under a spike | Diagnose | B: diagnosis |
| shares a design, diagram or code to check | Review | C: review |
| wants a design challenged: what can go, which assumption each cache, queue or service rests on, often against a latency target and a traffic pattern | Challenge | F: challenge |
| asks one specific question ("Kafka or SQS?", "do we need to shard?") | Decide | D: decision |
| is practising for a system design interview ("design YouTube") | Interview | E: interview walkthrough |

Pick the lightest mode that answers the request. A one-line question deserves a short decision, not a twenty-section design doc.

## Workflow

### 1. Gather the context and the numbers

Look in the conversation, repository and files first. Find out:
- What the product does, and its core actions (upload, watch, scroll, like, follow, comment, message, pay)
- Scale today and the target: daily active users, actions per user per day, content sizes, the ratio of reads to writes, where users are, growth rate
- Latency and availability expectations, and which features need strong consistency (payments, permissions) or can lag (counts, feeds)
- Team size, appetite for operations work, budget, and the existing stack
- Hard constraints: regions, regulations, devices

If a missing number would change the design (10 thousand users or 10 million), ask up to three focused questions. Otherwise write your assumptions into the output and carry on: a design with its assumptions stated is easy to correct. In Interview mode, state the requirements and assumptions first, as an interviewer expects.

Work with the stack the user already has. In Review or Diagnose mode on a codebase, read the relevant code and configuration before concluding anything.

### 2. Place it on the scaling ladder

Read `references/scaling-ladder.md`.

Decide which stage the product is at now and which stage the target implies. Design for the current stage plus the next one, build the cheap seams later stages need, and write down the triggers for the rest. A startup asking for "TikTok's architecture" gets a design it can launch next month, plus a roadmap to TikTok-like scale. It doesn't get thirty microservices.

### 3. Estimate capacity

Read `references/capacity-estimation.md`.

Work out peak requests per second for reads and writes, storage growth, outgoing bandwidth, concurrent connections and event volume. Name the dominant resource. For video it's usually CDN bandwidth and storage; for feeds, read traffic and fan-out; for chat, concurrent connections. Design effort goes where the dominant resource is. Finish with a unit cost (per daily user per month, from dated list prices), because at scale the bill often breaks before the servers do.

### 4. Classify every action

Read `references/processing-modes.md`.

Label each user action and incoming event **sync**, **async-internal** or **async-external** before choosing any technology, because the label decides what has to be built. At scale, most work leaves the request path: the request records the intent, and workers and stream consumers do the rest.

### 5. Model the data and choose stores

Read `references/data-partitioning-and-replication.md`.

List the entities and access patterns: who reads what, by which key, how often. Choose a store for each access pattern, a partition key for anything that will outgrow one machine, the ID scheme, and the consistency each feature needs. For connection limits and query shape, read `references/databases-and-pooling.md`.

### 6. Split services and choose hosting

Read `references/hosting.md`.

Split services by scaling profile, failure isolation and team ownership, not by fashion. Video processing, a real-time gateway and a feed service scale differently from the core API; a profile page and a settings page don't. Choose the hosting type per service.

### 7. Design the read path

Read `references/caching-at-scale.md`.

Decide the cache layers (client, CDN, application cache, database), how each is invalidated, and how hot keys and cache stampedes are handled. For video and images, delivery is covered in `references/media-pipelines.md`.

### 8. Design the write path and asynchronous work

- Background jobs: `references/workers-and-queues.md`
- Several consumers needing the same events, analytics pipelines, counters, the outbox pattern: `references/event-streaming.md`
- Payments and other providers that call back: `references/webhooks.md`

Every consumer must be idempotent, and every retry bounded and backed off.

### 9. Go deep on the domain

Pick what applies:
- Video or image upload, processing and playback, including live: `references/media-pipelines.md`
- Following feeds, ranked feeds, recommendations, search: `references/feeds-and-recommendations.md`
- Chat, live comments, presence, push and email notifications: `references/realtime-and-notifications.md`

In an interview or a short design, choose the two or three hardest parts and go deep on them, rather than covering everything thinly.

### 10. Plan for failure and operations

Read `references/resilience-and-multi-region.md`.

Cover timeouts, retries with jitter and budgets, rate limits, load shedding, graceful degradation, deploy safety, SLOs and observability, and redundancy across availability zones. Add multiple regions only when the stage calls for it.

### 11. Walk the failure modes

For every flow, ask the core questions:
- What if this step dies halfway, or runs twice?
- What if events arrive late, early or out of order?
- What if it takes longer than a timeout?
- What if the user closes the app straight after paying or uploading?

Then the scale questions:
- One item goes viral and a single key gets a large share of all traffic
- An account with millions of followers posts
- The cache is cold, or a cache node is lost
- A replica lags, or a shard, availability zone or region goes down
- A stream consumer falls hours behind
- Retries snowball into a storm
- A bad deploy reaches every user
- Traffic jumps tenfold in a minute, or the bill does in a month

Write the answers into the output. Most designs look fine on the happy path at average load. This pass is where the real problems show up.

### 12. Challenge your own design

Read `references/challenging-a-design.md`.

Before writing anything up, run the necessity test on every component beyond the baseline (one app, one database, object storage, a CDN, a jobs table). For each, name the job it does, the assumption it rests on (a number when the job is about load, latency or cost; otherwise an observable condition; label estimates as assumptions rather than inventing or dropping them), and the flip point: what would make it unnecessary. Test against today's peak and the next stage's peak from step 2, and say which. Cut or shrink what the numbers don't support. Then check the other direction: what do the numbers demand that the design lacks? Record why each kept component is there, and what you left out. In Challenge mode this test is the whole task: apply it to the user's design, against their latency target and traffic pattern.

### 13. Write the output

Read `references/output-formats.md` and use the template for the mode. For a filled-in design doc, see `references/examples/short-video-platform.md`.

In Diagnose mode, order fixes by how fast they take effect. What can change today through configuration, flags, limits and cache rules comes first; server code changes come next; anything that needs a client app release comes last, however important it is. In Review mode, give every item you advise postponing its own observable trigger.

## Principles

These come from how real systems failed as they grew. Hold to them, and explain the reasoning whenever one shapes a recommendation.

1. **Start simple, and name the upgrade trigger.** Every rung of the ladder adds operations work the team pays for daily. Move up when a measured signal says so (sustained database CPU, replica lag, queue age, the egress bill), not on a projection. Build the cheap seams early: globally unique IDs, stateless services, media straight to object storage, idempotent writes, an outbox for events.
2. **Estimate before you design.** Orders of magnitude decide the architecture. A short-video app with 10 million daily users serves petabytes of video a day from a CDN, while its core database sees only thousands of writes a second. The design effort belongs on delivery.
3. **Design around access patterns.** Choose keys and stores for how data is actually read and written. Precompute and denormalize for hot reads, and keep one normalized source of truth.
4. **Skew breaks systems, not averages.** Plan for the viral video, the celebrity account, the hot shard and the evening peak. Averages hide all of them.
5. **Keep bytes off the app servers.** Uploads go straight to object storage, and playback comes from a CDN. App servers handle metadata and permissions.
6. **Leave the request path quickly.** Record the intent synchronously, do the rest asynchronously, make every consumer idempotent, and make every retry bounded, backed off and jittered.
7. **Choose consistency per feature.** Payments, permissions and ownership need strong consistency. Counts, feeds and recommendations can lag by seconds or minutes, and that freedom is what makes them cheap to scale.
8. **At scale, caches carry load, so treat them as critical.** In a small app a cache should only make a working system faster, never make a broken one work. At scale the database can't serve the traffic without the cache, so plan for cold starts, stampedes, hot keys and lost nodes.
9. **Failure is normal, so degrade instead of dying.** Put timeouts on every call, keep fallbacks (a stale feed, a lower bitrate, a popular list), limit the blast radius (bulkheads, cells, regions), and practise failing on purpose.
10. **Buy before you build.** The big platforms built Vitess, Open Connect and custom transcoding chips because nothing existed at their scale. Managed databases, CDNs, streams and video APIs serve most products for a long time. Say when the bill or a hard limit justifies building.
11. **Treat callbacks and client events as untrusted and messy.** Verify the sender, store before acknowledging, acknowledge quickly, process asynchronously, and expect duplicates and any order. For payments, the webhook is the source of truth and the redirect is a fast path.
12. **Measure before and after.** SLOs and dashboards for each user journey come before scaling work. Without them, nobody can tell whether a change helped.
13. **Every component earns its place.** For each cache, queue, stream, replica or service, name the job it does, the assumption it rests on (with a number wherever the job is about load, latency or cost), and what would make it unnecessary. A design that can't say what it left out, and why, is a shopping list.

## Naming platforms

Name concrete products (Postgres, Vitess, DynamoDB, Cassandra, Redis, Kafka, Kinesis, SQS, S3, CloudFront, Fastly, Mux, MediaConvert, Kubernetes) as examples of a category, so the user can map the idea onto whatever they use. Don't present one vendor as the only answer unless the user's stack already commits them to it. When citing how a well-known company did something, describe it as what their public write-ups report, with a rough date, because those systems keep changing.

## Reference map

| File | Read it when |
|---|---|
| `references/scaling-ladder.md` | Always, for step 2; any "when should we..." question |
| `references/capacity-estimation.md` | Step 3; any numbers question; every interview |
| `references/processing-modes.md` | Step 4 |
| `references/data-partitioning-and-replication.md` | Replicas, sharding, IDs, choosing stores, counters, consistency |
| `references/databases-and-pooling.md` | Database access, query shape, "too many connections" |
| `references/hosting.md` | Choosing where services run: serverless, managed, containers, your own servers |
| `references/caching-at-scale.md` | Cache layers, invalidation, hot keys, stampedes |
| `references/workers-and-queues.md` | Background jobs, crons, queues |
| `references/event-streaming.md` | Kafka-style streams, outbox and change data capture, analytics and counters pipelines |
| `references/webhooks.md` | Payments, and any provider that calls back |
| `references/media-pipelines.md` | Video or image upload, transcoding, adaptive streaming, CDN, live streaming, moderation |
| `references/feeds-and-recommendations.md` | Feeds, fan-out, ranking, recommendations, search |
| `references/realtime-and-notifications.md` | WebSockets, chat, live comments, presence, push and email notifications |
| `references/resilience-and-multi-region.md` | Timeouts, retries, rate limits, degradation, SLOs, multi-region, chaos testing |
| `references/challenging-a-design.md` | Step 12; Challenge mode; latency budgets; "do we need a cache, queue or service?" |
| `references/output-formats.md` | Step 13, in every mode |
| `references/examples/short-video-platform.md` | You want to see a complete design doc |
