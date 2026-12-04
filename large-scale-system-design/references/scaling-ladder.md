# The scaling ladder

Systems don't jump from launch to hyperscale. They climb, one component at a time, when a measured limit forces the move. Use the ladder to place the product, design for the current stage plus the next one, and write down the triggers for everything after that.

User counts below are rough guides. The signals decide. Different parts of one product often sit on different rungs: video delivery may need stage 3 thinking while the core database is comfortably at stage 1.

## The stages

Each list is what products at that stage typically run, not a checklist. Anything beyond the stage 0 list still has to pass the necessity test (`challenging-a-design.md`).

### Stage 0: Launch (up to roughly 10,000 daily users)

- One app, built as a modular monolith, on serverless functions or a managed service
- One managed relational database (Postgres or MySQL) with automated backups and a pooled connection string
- Object storage for files, with a CDN in front for static assets and media
- Background jobs in a database table, triggered by a cron
- Managed services for everything that isn't the product: auth, payments, email, push notifications, video encoding
- Error tracking, uptime checks, and a dashboard of request latency and database CPU

**Move up when:** request latency climbs even after query fixes; the database CPU runs hot at peak; jobs outgrow the function timeout or the queue backlog keeps growing; connections run out.

### Stage 1: Growing (roughly 10,000 to 100,000 daily users)

- Stateless app instances behind a load balancer, with autoscaling, across several availability zones
- A connection pooler; a bigger database instance first, then read replicas for heavy reads and reporting
- A shared cache (Redis or Memcached) for hot reads, sessions, rate limits and counters
- A managed queue (SQS or similar) once the jobs table gets complicated
- Search through the database's full-text features, or a managed search service
- Product analytics events shipped to a warehouse
- SLOs for the key user journeys, and someone on call

**Move up when:** one table (likes, views, messages) dominates writes; several services need the same events; replica lag becomes visible to users; teams start blocking each other in one codebase.

### Stage 2: Scaling (roughly 100,000 to a few million daily users)

- Separate services for the parts that scale or fail differently: media processing, the feed, notifications, search, a real-time gateway. The core often stays a monolith for much longer than people expect
- An event stream (managed Kafka, Kinesis, Pub/Sub) feeding counters, search indexing, notifications, recommendations and analytics, with an outbox or change data capture to publish from the database
- Purpose-built stores for high-volume data: a wide-column or key-value store for messages, activity and timelines; an analytics database for creator dashboards
- Precomputed feeds and aggregated counters
- Rate limiting at the edge, feature flags, canary deploys
- Batch pipelines and a first learned ranking model for the feed

**Move up when:** the main database can't absorb the write volume on the largest sensible instance; one database holds so much data that backups and restores take hours; hot partitions appear; users far from the region complain about latency; a regional outage would be unacceptable.

### Stage 3: Large (roughly a few million to tens of millions of daily users)

- Sharding by the dominant key (user, channel, conversation), through Vitess, Citus, a distributed SQL database or a managed key-value store
- Time-ordered IDs that don't depend on one database's sequence
- A multi-stage recommendation pipeline with a feature store and near-real-time signals
- Multi-CDN delivery, efficient codecs for popular content, storage tiering
- Multiple regions for reads and disaster recovery; cell-based isolation to limit the blast radius
- Dedicated platform and reliability teams, chaos testing, capacity planning, cost engineering

**Move up when:** one region can't meet the latency or availability targets for a global audience; vendor bills at your volume exceed the cost of building; managed products hit hard limits.

### Stage 4: Hyperscale (hundreds of millions of daily users)

- Active-active serving across regions
- Custom infrastructure where vendors run out: Netflix's Open Connect appliances inside internet providers' networks, YouTube's Vitess and custom video transcoding chips, Meta's TAO and memcache tiers
- Global traffic engineering, hardware and codec research

Few companies reach this stage. It's mainly useful for understanding why big-tech write-ups look the way they do, and why copying them early hurts.

## Upgrade signals

| Signal | What it usually means | First move | Later move |
|---|---|---|---|
| Read latency creeping up | Slow queries, nothing cached | Fix queries and indexes, then cache | Read replicas, precomputed read models |
| Database CPU above roughly 70% at peak, sustained | The primary is saturated | Query fixes, a bigger instance, reads moved to replicas | Separate databases per domain, then sharding |
| "Too many connections" | Instances times pool size exceeds the database limit | A pooler; smaller pools per instance | Poolers per service or per shard |
| Users see stale data after writing | Replica lag | Route a user's reads to the primary briefly after they write | Reduce write volume; shard |
| Job or queue age keeps growing | Workers can't keep up | More workers, batching | A dedicated worker service, a managed queue |
| Several services want the same events | Point-to-point coupling | An outbox table that consumers poll | An event stream |
| One table dominates writes | A hot write path (views, likes, messages) | Buffered and aggregated writes | A wide-column or key-value store |
| One key takes a large share of traffic | A hot key (viral content) | In-process cache; CDN caching of public responses | Hot-key replication, request coalescing |
| The CDN bill is the largest line item | Delivery dominates cost | Better cache hit ratio; efficient codecs for popular content | Committed-use contracts, multi-CDN |
| Restores take hours; one database holds terabytes | The blast radius is too big | Archive cold data, partition big tables | Shard |
| Distant users see high latency | Physical distance | CDN and edge caching of public responses | Regional read replicas, multiple regions |
| One zone or region failing takes everything down | No redundancy | Multiple availability zones for everything | Regional failover, cells |
| Release lead time keeps rising because teams wait on each other's changes | Organizational scaling | Clear module boundaries inside the monolith | Extract services along those boundaries |

## Seams to build early

These cost little at launch and a lot to retrofit:
- **Globally unique, time-ordered IDs** (UUIDv7, ULID or a Snowflake-style scheme) rather than one database's auto-increment sequence
- **Stateless app servers**, with sessions in a shared store or signed tokens
- **An owner key on every row** (user, channel, workspace), which becomes the natural partition key later
- **Media straight to object storage**, with a CDN in front from day one
- **Idempotency keys** on write APIs and in every consumer
- **An outbox table** for domain events, even if only one consumer reads it today
- **Clear module boundaries** inside the monolith, so services can be extracted later
- **Feature flags and kill switches**
- **Request IDs in every log line**, and basic tracing
- **Cursor-based pagination** in public APIs (offsets break at scale and with changing feeds)

## What not to build early

Every "revisit when" below is something you can measure. When you defer an item in a design or review, give it a trigger like these, with a number, never just "when we grow".

| Tempting early | Why it hurts | Do instead | Revisit when |
|---|---|---|---|
| Microservices for a small team | Network failures, coordinated deploys, distributed debugging | A modular monolith | Release lead time keeps rising because teams wait on each other's changes, or one module's load needs different scaling or hardware (its peak CPU or memory differs from the rest several-fold) |
| Kafka | Cluster operations, schema management, consumer-lag alerts | A jobs table or managed queue, plus an outbox | Three or more consumers need the same events, or outbox polling takes a noticeable share (say 10%) of database load |
| Sharding | Cross-shard queries, rebalancing, operational load | Query fixes, caching, replicas, a bigger instance | Primary write CPU or I/O stays above about 70% at peak after query fixes on the largest sensible instance, or a restore takes longer than your recovery-time target |
| Active-active across regions | Conflict resolution, doubled cost | Multiple zones, backups copied to another region, a CDN | Distant users' measured p95 latency misses its SLO, or your committed recovery time is shorter than a tested failover takes |
| Your own CDN or transcoding farm | Huge fixed cost and specialist staff | A managed CDN and a video API | Spend at committed-use prices exceeds the fully loaded cost (people included) of building and running your own |
| A learned recommendation system | Needs data, infrastructure and ML staff | Follows plus time-decayed popularity and simple rules | Watch time or retention per user has been flat for several weeks, and you log millions of impressions a day to train on |
| Kubernetes | Cluster operations | Serverless or managed containers | You run roughly ten or more services, a managed platform's limits block you (GPUs, networking, cost at steady load), or deploy and operations work on it takes measurable hours each week; and someone owns the cluster |

## How the big platforms evolved

From their public engineering write-ups. Each moved one component when it hit a measured limit, and built custom only where no product existed at their scale.

- **YouTube** started on MySQL, added replicas, then sharded. It built Vitess (from 2010) to manage sharded MySQL, and later open-sourced it; it's now a CNCF project.
- **Netflix** suffered a database corruption in August 2008 that stopped DVD shipments for three days. That pushed it out of its own data centers onto AWS, a migration it reported complete in early 2016. From 2012 it built Open Connect, its own CDN, with caching appliances inside internet providers' networks. Its write-ups describe running active-active across AWS regions and practising evacuating a region.
- **Twitter** began as a Ruby on Rails monolith with frequent overload outages. It moved to services, introduced Snowflake IDs (2010), and precomputed home timelines in memory by fan-out on write, merging very large accounts in at read time.
- **Instagram** ran Django on Postgres, then sharded Postgres into thousands of logical shards on fewer physical servers, with IDs that embed the shard number (described in 2012).
- **Discord** moved message storage from MongoDB to Cassandra (described in 2017), then to ScyllaDB (described in 2023), driven largely by hot partitions and garbage-collection pauses.
- **TikTok's** parent company ByteDance published Monolith (2022), a recommendation system that keeps training on live engagement, so recommendations adapt quickly to what a user is doing now.
