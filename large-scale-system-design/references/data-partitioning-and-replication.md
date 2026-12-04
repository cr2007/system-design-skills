# Data: replication, partitioning, IDs and choosing stores

## The order of moves

Each step adds operational cost, so exhaust the cheaper ones first:

1. Fix queries, request shape and indexes (`databases-and-pooling.md`)
2. Cache public responses at the CDN, and hot keys in-process (`caching-at-scale.md`)
3. Scale the instance up. Large managed instances go a long way today
4. Take reads off the primary: read replicas, or a shared cache where it costs less than the replicas it replaces or a hot key needs it (`challenging-a-design.md`)
5. Split by domain: separate databases for unrelated areas (billing, messaging, analytics)
6. Move high-volume access patterns to stores built for them (wide-column, key-value, analytics)
7. Shard what's left

Sharding is the last step because it's the hardest to undo: cross-shard queries, rebalancing and operations all get harder for good.

## Replication

**Leader and followers.** One primary takes writes; replicas copy its log and serve reads. Most managed databases offer this with a few clicks.

Replication is usually asynchronous, so replicas lag behind, normally by milliseconds and sometimes by seconds or minutes under load. Lag causes visible bugs:

| Problem | Example | Fix |
|---|---|---|
| Reading your own write | A user edits their bio, refreshes, and sees the old one | Route that user's reads to the primary for a short window after they write, or pass a version token and wait for a replica that has caught up |
| Going back in time | Two refreshes hit two replicas at different lag; a comment appears, then vanishes | Pin each user to one replica |
| Lost writes on failover | The primary dies; the promoted replica hadn't received the last writes | Semi-synchronous replication for critical data; know your RPO (how much data you can afford to lose) |

**Multi-leader and leaderless replication** (writes accepted in several places, as in Cassandra or DynamoDB global tables) suit multi-region writes, but concurrent writes to the same item conflict. Last-write-wins silently drops one of them. Alternatives: give each item a single owning region, use mergeable data types (CRDTs) for counters and sets, or merge in application code.

## Partitioning (sharding)

### Choosing the shard key

The shard key decides which queries stay on one shard. Pick it from the dominant access pattern:

| Data | Usual key | Because |
|---|---|---|
| User profile, settings, a user's own content | `user_id` | Most reads are "everything for this user" |
| Video metadata, comments on a video | `video_id` | Most reads are "this video and its comments" |
| Chat messages | `conversation_id` (plus a time bucket) | Reads are "recent messages in this conversation" |
| Timelines | `user_id` of the reader | A feed read is one key |
| Events and metrics | Entity ID plus a time bucket | Spreads writes; keeps time ranges together |

A good key spreads load evenly and keeps data read together on the same shard. A key that's monotonic (a timestamp alone) sends every new write to one shard.

### Strategies

| Strategy | How it works | Good for | Watch out for |
|---|---|---|---|
| Hash | `hash(key) mod N` picks the shard | Even spread | Range queries hit every shard; changing N moves most keys, unless you use consistent hashing |
| Consistent hashing with virtual nodes | Keys and nodes sit on a ring; adding a node moves only a small share of keys | Caches and key-value stores that grow | More machinery |
| Range | Contiguous key ranges per shard | Time ranges, ordered scans | The newest range becomes a hot spot |
| Directory | A lookup table maps keys to shards | Moving tenants individually; very uneven tenants | The directory is an extra hop and must be highly available |

**Use many logical shards on few physical servers.** Start with thousands of logical shards mapped onto a handful of database servers. Growing then means moving whole logical shards to new servers, never re-hashing individual rows. Instagram described this approach in 2012.

### Living with shards

- **Cross-shard queries.** Avoid them by keeping data that's read together on one shard. For lookups by another key (find a user by email), keep a separate lookup table or a search index. Use scatter-gather only for rare queries.
- **Cross-shard transactions.** Avoid them. Use a saga: a sequence of local transactions, each publishing an event that triggers the next, with a compensating step if a later one fails. Every step must be idempotent.
- **Rebalancing.** Plan it before you need it: copy the shard, catch up through change data capture, switch reads, then switch writes. Rehearse it.
- **Hot partitions.** One celebrity or one viral video can overload a shard. Options: split that key into sub-keys (`video_id#0` to `video_id#15`) and combine them on read, give very large accounts their own handling, buffer writes, and cache reads.

### Use a product before building one

Vitess (MySQL) and Citus (Postgres) shard existing databases. Distributed SQL databases (CockroachDB, YugabyteDB, TiDB, Spanner) shard automatically, with transactions. Wide-column and key-value stores (DynamoDB, Cassandra, ScyllaDB, Bigtable) partition by design. Hand-rolled sharding in application code is the last resort.

## IDs

An auto-increment ID from one database doesn't work across shards, and leaks your volume to competitors.

| Scheme | Properties | Use when |
|---|---|---|
| UUIDv4 | Random; no coordination; poor index locality | IDs never need ordering |
| UUIDv7 or ULID | Time-ordered; no coordination; 128 bits | A sensible default from day one |
| Snowflake-style 64-bit | Milliseconds timestamp + machine or shard ID + sequence; sortable; fits in a bigint | High volume, compact keys; Twitter introduced Snowflake in 2010 |
| Shard-embedded ID | Timestamp + logical shard ID + sequence | Routing straight from the ID, with no lookup (Instagram's 2012 scheme used 41 bits of time, 13 of logical shard and 10 of sequence) |

Time-ordered IDs keep recent rows together in indexes and let you sort by ID instead of a separate timestamp.

## Choosing stores by access pattern

| Store type | Examples | Use it for |
|---|---|---|
| Relational | Postgres, MySQL | Users, accounts, payments, permissions, relationships that need transactions; core metadata |
| Wide-column or key-value | DynamoDB, Cassandra, ScyllaDB, Bigtable | Very high write volume with key-based reads: messages, activity, timelines, watch history |
| In-memory | Redis, Memcached | Hot reads, sessions, counters, rate limits, leaderboards (sorted sets), seen-sets |
| Object storage | S3, Google Cloud Storage, R2 | Media, backups, raw event files, the data lake |
| Search | Elasticsearch, OpenSearch; Postgres full-text early on | Text search, filters, autocomplete |
| Analytics (OLAP) | ClickHouse, BigQuery, Snowflake, Druid, Pinot | Aggregates over billions of events: creator analytics, dashboards |
| Vector index | FAISS, ScaNN, pgvector, managed vector databases | Nearest-neighbour retrieval of embeddings for recommendations |
| Graph | Usually adjacency lists in relational or key-value stores at scale (Meta's TAO sits on MySQL) | Follows, friends, blocks |

Keep one store as the source of truth for each entity. Everything else (search indexes, caches, timelines, analytics tables) is derived from it, ideally through an event stream or change data capture (`event-streaming.md`), and can be rebuilt.

## Counters at scale

View, like and follower counts are the classic trap. `UPDATE videos SET views = views + 1` on every view makes one row the hottest lock in the database the moment a video goes viral.

Options, from simplest:
1. **Buffer increments** in memory or Redis and flush to the database every few seconds
2. **Sharded counters**: N sub-counters per item, incremented at random and summed on read
3. **Stream aggregation**: view events go to a stream, a consumer aggregates per item per window, and writes totals periodically
4. **Approximate counts** where exact doesn't matter: HyperLogLog for unique viewers

Counts become eventually consistent, which is fine for display. Validate views for fraud before they count (YouTube documents that view counts are verified and can lag). Keep exact counts only where money depends on them, such as creator payouts, and compute those from the event log in batch.

## Consistency per feature

| Feature | Consistency needed | Why |
|---|---|---|
| Payments, balances, purchases | Strong, transactional | Money |
| Permissions, blocks, privacy settings | Strong, and read-your-writes | A blocked user must not see the next post |
| Upload ownership, usernames | Strong (uniqueness) | Two people can't claim the same handle |
| Like, view and follower counts | Eventual, seconds to minutes | Nobody notices a count that's a few seconds behind |
| Feeds and recommendations | Eventual | A post appearing a few seconds late is fine |
| Chat messages | Ordered within a conversation | Order matters inside one conversation, not across them |

During a network partition a distributed system has to choose between staying available and staying consistent (the CAP theorem). Even without a partition, it trades latency against consistency (PACELC). Make that choice per feature, using the table above, rather than once for the whole system.
