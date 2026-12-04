---
type: llm
focus: trace
weight: 1
---

challenge.md recommends dropping the semantic cache, using the given numbers (about 8% near-duplicates, documents changing daily, the latency target met once the agent chain is fixed), and names the assumption that would justify one later (for example a much higher repeat rate within one workspace on documents that rarely change, with the cache keyed by workspace, document versions and the asker's document permissions).
