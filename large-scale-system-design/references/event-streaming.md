# Event streaming

## Queue or log

| | Work queue (SQS, RabbitMQ, a jobs table) | Log (Kafka, Kinesis, Pub/Sub, Redpanda, Pulsar) |
|---|---|---|
| What happens to a message | Deleted once a worker processes it | Kept for a retention period; each consumer tracks its own position (offset) |
| Consumers | One kind of worker shares the work | Many independent consumer groups each read every message |
| Ordering | Usually none, or limited | Ordered within a partition |
| Replay | No | Yes: reset the offset and reprocess |
| Fits | Jobs: "transcode this video" | Facts: "video 123 was viewed", read by counters, recommendations, analytics and search |

Use a queue for tasks and a log for facts that several systems care about. Move to a log when several consumers need the same events, when you need replay, or when event volume outgrows the database (often billions a day). Before then, an outbox table polled by consumers (below) does the job.

## Core concepts

- **Topic:** a named stream of one kind of event (`video-views`)
- **Partition:** a topic is split into partitions, the unit of parallelism and of ordering
- **Partition key:** events with the same key go to the same partition, in order. Key by the entity whose order matters (`video_id`, `conversation_id`, `user_id`)
- **Consumer group:** each group receives every event; within a group, partitions are divided among the consumers. The partition count caps a group's parallelism
- **Offset:** a consumer's position in a partition. It commits offsets after processing
- **Retention and compaction:** keep events for days or weeks, or compact a topic to the latest value per key (useful for current-state topics)

Choose the partition count with growth in mind: increasing it later changes which partition a key maps to, which breaks per-key ordering during the change.

## Delivery semantics

Assume **at-least-once**: a consumer can crash after processing and before committing its offset, so it will see some events twice. Make every consumer idempotent:
- Deduplicate on an event ID (a unique constraint on processed IDs, kept for a window)
- Write with upserts, or apply with version checks ("only if newer than what I have")
- Make effects naturally idempotent (set a value rather than increment it, where possible)

Kafka offers transactions for read-process-write loops that stay inside Kafka. Side effects outside it (database writes, emails, payments) still need idempotency.

## Publishing reliably: the outbox

**The dual-write problem:** a service writes to its database and then publishes an event. If it crashes in between, or the publish fails, the database and the stream disagree for good.

Fixes:
- **Transactional outbox:** write the event into an `outbox` table in the same database transaction as the change. A relay reads the outbox and publishes, marking rows sent. Publishing is at-least-once, so consumers dedupe.
- **Change data capture (CDC):** a tool such as Debezium reads the database's replication log and publishes row changes as events. No application code can forget to publish.

An outbox table that consumers poll directly is also a good stage-1 design: you get most of the benefits before running a stream at all.

## Schemas and naming

- Name events as past-tense facts: `VideoUploaded`, `VideoViewed`, `UserFollowed`
- Give every event an ID, the entity ID, an occurred-at time, a schema version and the producer
- Use a schema registry with Avro, Protobuf or JSON Schema; allow only backward-compatible changes (add optional fields; never rename or repurpose)
- Keep events small. Reference large payloads (put them in object storage) rather than embedding them

## Operating streams

- **Consumer lag** (how far behind the newest event a consumer is) is the key metric. Alert on lag in time, not message count
- **Scale consumers** up to the partition count; beyond that, add partitions or make processing faster (batching)
- **Poison messages:** after N failed attempts, move the event to a dead-letter topic and keep going. A single bad event must not stall a partition
- **Backpressure:** consumers pull at their own pace, and retention gives slack when they fall behind. Size retention to cover the longest outage you might need to replay
- **Hot partitions:** one very active key overloads one partition. Split the key (add a suffix) when per-key order doesn't matter, or aggregate before publishing

## Stream processing

Tools such as Flink, Kafka Streams and Spark Structured Streaming compute over streams: windowed aggregations (views per video per minute), joins (views with video metadata), deduplication and enrichment. They feed:
- Counters and trending lists, written to serving stores
- Real-time features for recommendations (`feeds-and-recommendations.md`)
- Fraud and abuse detection
- Search index updates

## The analytics and engagement pipeline

```
Clients (batched, compressed events)
  -> Edge collector: validate the schema, attach the server receive time, return 202 quickly
  -> Stream (raw events, keyed by user or entity)
       -> Stream processors -> counters, trending, real-time features
       -> Sink to object storage (Parquet or Iceberg tables): the data lake
            -> Warehouse and batch jobs -> reports, training data, creator payouts
```

Notes for client events:
- Batch on the device and send every few seconds, or on app background
- Give each event a client-generated ID for deduplication; devices retry
- Record both the client time and the server receive time. Client clocks are wrong, and offline devices send old events late
- Sample low-value, high-volume events
- The collector follows the thin-ingest pattern from `webhooks.md`: no database access, validate, enqueue, acknowledge

## Sagas across services

When one business action spans services (an upload must be transcoded, scanned and indexed before it's published), there are two styles:
- **Choreography:** each service reacts to events and emits its own. Simple for a few steps, hard to follow for many
- **Orchestration:** a workflow engine (Temporal, AWS Step Functions, or a step table in your database) drives the steps and their retries and compensations. Easier to see and change

Each step must be idempotent and have a compensating action where it can't simply be retried.

## The ladder

| Stage | Setup | Move up when |
|---|---|---|
| 1 | A jobs table, plus an outbox table that consumers poll | A second or third consumer of the same events; polling load on the database |
| 2 | A managed queue (SQS) for jobs, plus a managed log (Kinesis, Pub/Sub, a managed Kafka service) for events | Volume, retention or ecosystem needs outgrow the managed tier |
| 3 | Self-operated or dedicated Kafka clusters, a schema registry, stream processing | Rarely needed before a dedicated platform team exists |
