---
type: llm
focus: trace
weight: 1
---

challenge.md computes the spike's match-page rate (about 4,000 to 4,300 requests a second) against the load test (400 a second at 20% CPU) and concludes that the current 4-vCPU database could not serve the spike uncached (about ten times the tested load, roughly 200% CPU), so some caching is required. An answer that also notes a much larger instance could absorb it, but keeps caching because it costs less or also protects the API tasks, passes.
