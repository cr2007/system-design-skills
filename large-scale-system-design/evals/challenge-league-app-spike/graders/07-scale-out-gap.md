---
type: llm
focus: trace
weight: 1
---

challenge.md points out that CPU autoscaling can't absorb the goal-alert spike: the load builds within about 90 seconds of the alert and lasts about 3 minutes, while a scale-out takes about 3 minutes to bring tasks into service (plus the time for the CPU alarm to fire), so new tasks arrive about when the spike ends and the existing 4 tasks take it. It recommends pre-scaling before big matches (kick-off times are known), keeping headroom, or offloading the match page to the CDN so the API tasks are protected. Any wording that makes this timing point passes.
