---
type: llm
focus: trace
weight: 1
---

challenge.md checks its verdicts against the stated latency targets, not only the traffic numbers: for example that the load-tested 22 ms p95 fits well inside 150 ms, so the match-page problem is database saturation at the spike rather than slow queries; that a synchronous chat insert of a few milliseconds fits well inside the 300 ms target; or that a cache TTL must stay within the 10-second goal budget. At least two such checks are needed to pass.
