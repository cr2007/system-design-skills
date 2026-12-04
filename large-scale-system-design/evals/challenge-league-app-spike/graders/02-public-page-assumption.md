---
type: llm
focus: trace
weight: 1
---

challenge.md names the assumption that makes the Redis match-page cache unnecessary: the match page is the same for every user and can be a few seconds stale within the 10-second goal target, so a short-TTL CDN cache (or a short in-process cache with request coalescing) can replace it.
