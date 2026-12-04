# Example: a filled-in design doc

The request: *"We're six engineers building a short-video app: 15-to-60-second clips, a For You feed, follows, likes, comments and basic creator analytics. iOS, Android and web. We launch in the UK and Ireland, expect about 200,000 daily users in the first year, and want a path to 10 million within three years. We're on AWS. Creator tips through Stripe come later in the first year."*

---

# Clipstream: architecture

## Summary
A modular monolith on managed containers serves the API, backed by Aurora Postgres, Redis and S3, with CloudFront delivering all video. Uploads go straight to S3, a managed transcoder produces an adaptive bitrate ladder, and nothing leaves limited visibility until moderation passes. The feed starts as heuristic ranking over cached candidate pools, built on an event stream that will later feed a learned recommendation pipeline. Delivery bandwidth is the dominant resource from day one (about 2 PB a month at launch scale), so the design puts most of its care into the CDN path and keeps everything else simple.

## Requirements and assumptions
- Core actions: upload, watch, scroll the feed, like, comment, follow, view creator analytics; tips later
- Launch target 200,000 daily users; roadmap to 10 million
- Audience in two time zones at first, so evening peaks are sharp: peak factor 3 (assumption)
- 30 minutes of watching per user per day; 1.5 Mbps average delivered bitrate (assumption: mostly phones)
- 2% of users upload one clip a day; about 30 MB per original, about 20 MB for all renditions
- Strong consistency for accounts, permissions, blocks and tips; counts and feeds may lag by seconds
- Six engineers, no dedicated operations team: managed services wherever possible
- Legal duties for user-generated content (illegal content reporting, age rules) are outside this design; they're flagged in open questions

## Capacity estimates
| Quantity | Calculation | 200k daily users | 10M daily users | Decision it drives |
|---|---|---|---|---|
| Peak concurrent viewers | users × 30 ÷ 1,440 × 3 | About 12,500 | About 625,000 | |
| Peak egress | viewers × 1.5 Mbps | About 19 Gbps | About 940 Gbps | All video from a CDN; multi-CDN later |
| Egress per month | average Gbps × seconds ÷ 8 | About 2 PB | About 100 PB | The largest cost at every stage |
| New storage per day | uploads × 50 MB | About 200 GB | About 10 TB | S3 with lifecycle tiering |
| Feed requests at peak | users × 6 pages ÷ 86,400 × 3 | About 40 a second | About 2,100 a second | Cached candidate pools; stateless ranking |
| Engagement events at peak | users × 100 ÷ 86,400 × 3 | About 700 a second | About 35,000 a second | An event stream from day one; aggregated counters |
| Like and comment writes at peak | users × 11 ÷ 86,400 × 3 | About 75 a second | About 3,800 a second | Postgres now; a key-value store on the roadmap |

**Dominant resource:** CDN egress. Second: event volume and the feed pipeline as the product grows. The metadata database is comfortably small at launch.

## Stage on the scaling ladder
Launching at stage 0 to 1, designed for stage 2. Seams built now for stage 3: UUIDv7 IDs, an owner key on every row, stateless services, media straight to S3, an outbox, events on a stream, cursor pagination.

## Actions and how they're processed
| Action or event | Mode | Why |
|---|---|---|
| Load a feed page | Sync | Served from cached pools and cached metadata |
| Upload a clip | Sync session, then async-internal | Bytes go to S3 directly; transcoding and moderation run afterwards |
| Transcoding | Async-external | MediaConvert reports completion through EventBridge |
| Like, comment, follow | Sync write, async counts | Immediate feedback; counts catch up within seconds |
| Views and watch progress | Async-internal (stream) | Batched from devices; never one database write each |
| New-upload notifications to followers | Async-internal, then async-external | Batched fan-out through a queue; push providers deliver |
| Tip a creator (later) | Async-external | The Stripe webhook is the source of truth |

## APIs
- `POST /uploads` creates an upload session and returns presigned multipart URLs; `POST /uploads/{id}/complete` (idempotent)
- `GET /feed?cursor=` returns 10 video IDs with metadata and playback URLs
- `POST /videos/{id}/like` and `DELETE` (idempotent per user and video)
- `GET /videos/{id}/comments?cursor=`, `POST /videos/{id}/comments` with a client-generated ID
- `POST /events` accepts batches of engagement events and returns 202

## Data model and storage
| Entity | Store | Key | Notes |
|---|---|---|---|
| Users, follows, blocks | Aurora Postgres | `user_id` | Source of truth; strong consistency |
| Videos (metadata, status, visibility) | Aurora Postgres | `video_id` (UUIDv7), `creator_id` | Counts are denormalized copies, updated in batches |
| Likes | Aurora Postgres | Unique (`user_id`, `video_id`) | Moves to DynamoDB or ScyllaDB on the roadmap |
| Comments | Aurora Postgres | (`video_id`, `comment_id`) | Cursor pagination by comment ID |
| Counters, trending pools, seen-sets, rate limits | Redis | Per video, per region, per user | Derived; rebuildable from the stream archive |
| Originals and renditions | S3 | `videos/{video_id}/...` | Lifecycle rules move cold renditions to cheaper tiers |
| Raw events | Kinesis, then S3 as Parquet | Partitioned by date | The training data for later ranking models |
| Creator analytics | Athena over S3 now, ClickHouse later | `creator_id`, date | Refreshed hourly |

## Services and hosting
| Service | Responsibility | Hosting type | Example platform | Why |
|---|---|---|---|---|
| API (modular monolith) | Accounts, videos, feed, social graph, comments | Managed containers across three zones | ECS on Fargate behind a load balancer | Steady traffic; in-process caches for hot keys; no cluster to run |
| Event collector | Validate and enqueue client events | Serverless functions | Lambda behind API Gateway | Bursty, stateless, no database access |
| Workers | Counters flush, trending pools, fan-out, notifications, transcode bookkeeping | Managed containers | ECS on Fargate, scaled on queue age | Long-running consumers |
| Transcoding | Adaptive bitrate ladder, thumbnails | Managed media service | AWS Elemental MediaConvert (Mux is an alternative) | No encoding team needed yet |
| Delivery | Video segments, images, short-TTL public API responses | CDN | CloudFront with an origin shield | 19 Gbps at peak only works from the edge |

## Data flow
```mermaid
flowchart LR
  C[Apps and web] --> CDN[CloudFront]
  CDN --> S3[(S3 renditions)]
  CDN --> API[API monolith]
  C -- presigned multipart --> UP[(S3 originals)]
  UP -- object created --> Q1[SQS]
  Q1 --> W[Workers]
  W --> MC[MediaConvert]
  MC --> S3
  MC -- job complete --> EB[EventBridge] --> Q1
  API --> PG[(Aurora Postgres)]
  API --> R[(Redis)]
  C -- event batches --> COL[Event collector] --> K[Kinesis]
  K --> W
  K --> FH[Firehose] --> LAKE[(S3 data lake)]
  W --> R
  W --> PG
  PG -- outbox --> W
  W --> PUSH[APNs and FCM]
```

## Read path
- Segments and thumbnails are immutable, with long TTLs at CloudFront; an origin shield in one region protects S3.
- Public video metadata responses are cached at the CDN for 5 seconds and in-process for 2 seconds, which absorbs viral spikes.
- Feed pages are personal, so they aren't cached whole; they're assembled from cached pools and cached metadata.
- The client prefetches the first segment of the next three videos, so swipes start instantly.

## Write path and asynchronous work
- Domain events (video published, followed, liked) go to an outbox table in the same transaction, and a relay publishes them to SQS for workers.
- Client events go collector to Kinesis. Two consumers: a counter aggregator that increments Redis and flushes totals to Postgres every 10 seconds, and Firehose writing Parquet to S3.
- Every consumer deduplicates on event IDs, and every job uses idempotency keys.

## Domain deep dives

**Media pipeline.** Upload session, then presigned multipart upload to S3, then on completion (S3 event plus the client's `complete` call, deduplicated by session ID) a worker probes the file and submits two MediaConvert jobs: a fast one with 360p and 720p renditions, so the clip can publish within about a minute, then the full CMAF ladder for HLS and DASH. The moderation scan runs in parallel; the video stays visible only to its creator until both the fast rendition and moderation pass. Playback uses signed CloudFront cookies issued per session.

**Feed, version 1.** Candidates from four pools: trending per region (a Redis sorted set rebuilt every minute from time-decayed completion, like and share rates), fresh uploads under staged exposure (each new clip shown to a few hundred likely viewers, and promoted to the trending candidates if completion beats a threshold), recent posts from followed creators (a pull query, since follow graphs are small at launch), and more from creators the user finished or liked. A heuristic score combines engagement, freshness and affinity to the creator; rules prevent two clips from one creator in a row; a per-user seen-set in Redis filters repeats. Every impression is logged with a request ID, which is what makes a learned ranker possible later.

**Notifications.** "New upload from someone you follow" fans out in batches of 1,000 followers through SQS, active users first, with an idempotency key per user and video, frequency caps, and quiet hours.

**Tips (later).** Stripe Checkout, with the webhook as the source of truth: verified, stored with a unique event ID, acknowledged, then credited through a ledger. A nightly reconciliation runs against Stripe.

## Hot spots and skew
- **A clip goes viral:** segments come from the CDN; the metadata response is cached at the edge and in-process; the like counter lives in Redis (replicated across sub-keys if one node runs hot); comment writes are rate-limited per user, and the top comments are cached for 5 seconds.
- **A large creator posts:** fan-out is batched and asynchronous; at stage 2, followers of very large accounts pull their posts at read time instead.
- **The evening peak:** autoscaling on request rate and queue age, pre-scaled before scheduled pushes.

## Resilience and operations
- SLOs: feed response p95 under 300 ms server-side; video start time p75 under 1 second, measured on devices; upload success above 99%
- Timeouts on every call; one retry layer with jittered backoff; circuit breaker around moderation and MediaConvert submission
- Degradation: if feed ranking is slow, serve the trending pool unranked; if Redis is lost, hide counts and serve the cached trending list from the last snapshot
- Three availability zones; Aurora backups copied to a second region; restores tested quarterly
- Canary deploys with automatic rollback; feature flags for every new feed rule

## Failure modes
| Scenario | What happens | Mitigation |
|---|---|---|
| The upload drops at 80% | User has to retry | Resumable multipart upload from the last part |
| `complete` and the S3 event both arrive | Two processing runs | Idempotent on the upload session ID |
| MediaConvert job fails | Clip stuck in "processing" | Retries with backoff; after three failures, mark failed and tell the creator |
| A malformed file | Transcode fails repeatedly | Probe first; cap attempts; mark invalid |
| A viral clip | Metadata and counter hot keys | Edge and in-process caching; buffered counters; key replication |
| Counter flush worker dies | Counts stall | Redis keeps accumulating; the flush resumes; counts are eventually correct |
| Kinesis consumer falls behind | Trending goes stale | Alert on iterator age; scale consumers; the feed still serves the last pool |
| Redis node lost | Cache misses hit Postgres | Load shedding on misses; hide counts; warm gradually |
| A bad deploy | Errors on every request | Canary plus automatic rollback |
| A push to all users at 8 pm | Ten times the traffic in a minute | Pre-scale; stagger sends over 15 minutes |
| Harmful content goes viral | Policy and legal exposure | Staged visibility; a global block checked at playback authorization; CDN purge |

## Cost drivers
1. **CDN egress,** by far. Levers: cache hit ratio, a 720p cap on small screens, efficient codecs for popular clips, a committed-use contract as soon as volume is predictable.
2. **Transcoding minutes.** Lever: an in-house chunked pipeline on spot instances once the bill exceeds the cost of an engineer to run it.
3. **Storage growth.** Lever: lifecycle tiering; delete originals of rejected uploads.
4. **Moderation per minute.** Lever: hash matching and cheap classifiers first, expensive review only for borderline cases.

**Unit cost:** about 10 GB of delivery per daily user per month at both scales (2 PB ÷ 200,000 users; 100 PB ÷ 10 million). So delivery costs roughly 10 GB × the CDN's price per GB, per daily user per month. Take that price from CloudFront's current pricing page, note the date, and show list and committed-use figures side by side; then compare the result with expected revenue per user. At list prices, egress dominates the bill at both scales.

## Why each component is here
| Component | Job it does | Assumption it rests on | Flip point |
|---|---|---|---|
| Redis | Feed candidate pools (trending sets rebuilt every minute); aggregated counters; seen-sets | Skew now, capacity at the stage-2 load. Even at launch, a viral clip turns its counters into hot rows taking thousands of updates a minute, and every feed request reads the pools. At 10M users, 35,000 events and about 2,100 feed requests a second couldn't touch Postgres at all | Judged against launch alone, a jobs-table aggregator and a pools table in Postgres would do. Revisit if growth stalls below about 1M daily users and no clip draws more than about 100 counter updates a second |
| SQS | Delivers outbox events, S3 upload events and MediaConvert completions to workers | Functional: S3 and EventBridge deliver events to a queue or function, not to a database table; several worker types consume them | Upload completion comes from the client and transcoding reports by webhook: then the jobs table would do |
| Kinesis plus Firehose | Engagement events to the counter aggregator and the S3 archive | Two consumers need the same events, counters must be rebuildable by replay, and volume reaches 35,000 a second at target | One consumer and no need to replay: batch events straight to S3 |
| Aurora replica | Failover target in another zone; reporting reads | Availability: losing a zone must cost under a minute of database downtime (promoting the replica), not the ten minutes or more of recreating the writer instance, which needs manual action if the whole zone is down | None at this stage: it's cheap insurance |
| Lambda event collector | Validates and forwards client events | Built now as a cheap seam for the stage-2 load: at launch, 700 events a second would fit in the API, but at 10M users 35,000 a second would crowd it, and a small stateless function is easier to start separate than to split out later | Growth stalls below about 1M daily users (about 3,500 events a second at peak): fold it back into the API |

## Left out on purpose
| Component | Why it isn't needed now | Trigger to add it |
|---|---|---|
| A cache of whole feed pages | Pages are personal and read once or twice before they change, so the hit ratio would be poor. They're assembled from cached pools and metadata, which millions of pages share | Measured reuse: a user's assembled page is read several times before it changes, and assembly takes most of the 300 ms feed SLO |
| Kubernetes | Two services run on Fargate and one on Lambda, with no cluster to operate | Roughly ten services, or a need the managed platform can't meet (ECS on EC2 covers GPUs for ranking models, so GPUs alone aren't the trigger) |
| A WebSocket gateway | Nothing is live at launch: comments and counts refresh when a screen opens | Live streaming or live comments are scheduled (see open questions) |

## Scaling roadmap
| Component | Now | Upgrade trigger | Next |
|---|---|---|---|
| Feed | Heuristic pools in Redis | Engagement plateaus; enough logged impressions to train on (around 1M daily users) | Two-stage pipeline: embedding retrieval plus a learned ranker, a feature store, real-time features from the stream |
| Likes, comments, watch history | Aurora Postgres | These tables dominate write CPU, or primary CPU stays above 70% at peak | DynamoDB or ScyllaDB keyed by video and user |
| Core database | One Aurora primary plus a replica | Writes or size outgrow the largest sensible instance | Shard by `user_id` (Citus or Vitess-style), using the owner keys already on every row |
| Events | Kinesis plus Firehose | More consumers and teams, longer retention, schema governance | Managed Kafka with a schema registry and Flink |
| Transcoding | MediaConvert | The bill justifies a team; popular clips need AV1 or HEVC | Own chunked pipeline on spot instances |
| CDN | CloudFront | Egress is the top cost; regional quality issues | Multi-CDN steered by real-user measurements |
| Services | Modular monolith | Release lead time rising because teams wait on each other; feed ranking CPU several times the rest of the API at peak | Extract feed and ranking, media, notifications |
| Search | Postgres full-text | Search p95 above about 300 ms, or search queries above about 20% of database CPU | OpenSearch, fed by change data capture |
| Regions | One region, three zones, global CDN | p95 API latency for a new market's users misses the SLO, or the committed recovery time is shorter than restoring from backups takes | A warm standby region, then regional read stacks |

## Open questions
- Which markets come after the UK and Ireland, and when? That decides the second region.
- Is live streaming on the roadmap? It needs a real-time ingest path and live chat.
- What are your legal obligations for user-generated content in each launch market? They shape the moderation pipeline and retention.
- How long must originals be kept after renditions exist?
