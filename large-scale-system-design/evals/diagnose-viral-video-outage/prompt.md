---
tags: [skill-creator]
max_turns: 20
timeout_seconds: 600
allowed_tools: [Read, Glob, Grep, Skill, Write, Edit, Bash]
---

last night one of our creators' videos blew up (shared by a huge account) and our video page went down for ~40 min. stack: node api on kubernetes, redis cluster (6 shards) for caching, postgres primary + 2 replicas. what we saw: one redis shard pinned at 100% cpu while the others were idle. the api caches GET /videos/:id responses in redis with a 60s ttl, and roughly every 60s we saw postgres connection spikes and lots of identical `SELECT ... FROM videos WHERE id = $1` queries. every view also runs `UPDATE videos SET view_count = view_count + 1 WHERE id = $1` on the primary, and the pg logs show lots of lock waits on that row. api pods autoscaled from 20 to 120 and then postgres hit max_connections. the mobile clients retry 3x on errors. what happened and what should we fix, in order? write diagnosis.md
