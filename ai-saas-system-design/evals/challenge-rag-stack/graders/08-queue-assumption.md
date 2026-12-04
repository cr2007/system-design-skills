---
type: llm
focus: trace
weight: 1
---

challenge.md answers which assumption would make a background queue for ingestion unnecessary, whether it reads 'the queue' as Kafka or as any jobs queue. For example: every connected source small enough, and changing slowly enough, that a webhook handler or a scheduled sync can fetch, chunk and embed everything pending in one pass within the time limit and the embedding provider's rate limits, with no bulk imports. It explains that onboarding imports of up to 20,000 documents break that assumption. An answer that reads 'the queue' as Kafka passes if it names what makes a broker unnecessary and separately says whether a job queue is still needed.
