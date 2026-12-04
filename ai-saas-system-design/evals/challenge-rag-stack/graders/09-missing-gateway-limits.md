---
type: llm
focus: trace
weight: 1
---

challenge.md identifies protections the design lacks that the numbers demand: a single gateway for model calls with a concurrency cap within the provider quota; per-workspace rate limits or spend caps before launch, not after; and one explicit owner for timeouts and retries on the question path, replacing the per-agent SDK defaults (long default timeouts and retries on each of several sequential calls can blow the 2.5 s budget and multiply calls during provider 429s). Either kind of retry wording passes.
