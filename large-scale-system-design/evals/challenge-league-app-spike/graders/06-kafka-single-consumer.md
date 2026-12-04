---
type: llm
focus: trace
weight: 1
---

challenge.md cuts, defers or replaces Kafka (for example with batched delivery straight to S3) because only one consumer reads the events, and gives a trigger for adopting a stream later (for example more consumers of the same events, or a need to replay).
