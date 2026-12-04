---
type: llm
focus: trace
weight: 1
---

challenge.md keeps a caching layer for match pages during the spike (a CDN TTL, an in-process cache, or a slimmed-down Redis), rather than removing caching altogether.
