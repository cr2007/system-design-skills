---
type: llm
focus: trace
weight: 1
---

challenge.md keeps document ingestion asynchronous, because onboarding imports of up to 20,000 documents (about 300,000 chunks) can't run inside a request, but replaces Kafka with a jobs table or simple queue and gives a trigger for adopting a broker.
