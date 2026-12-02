---
tags: [skill-creator]
max_turns: 20
timeout_seconds: 600
allowed_tools: [Read, Glob, Grep, Skill, Write, Edit, Bash]
---

here's the endpoint that generates AI reports for our B2B research tool. users pick a topic, we pull relevant chunks from the workspace's uploaded docs (pgvector) and have claude write a structured report. it works in dev. can you review it before we open it to our first 30 customers? put the review in review.md

Input files: route.ts
