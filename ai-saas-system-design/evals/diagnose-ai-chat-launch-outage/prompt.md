---
tags: [skill-creator]
max_turns: 20
timeout_seconds: 600
allowed_tools: [Read, Glob, Grep, Skill, Write, Edit, Bash]
---

launch day was a disaster. our AI chat app (next.js route handlers on vercel, postgres on RDS through prisma, claude api for the replies) fell over at around 400 concurrent users. symptoms all at once: postgres `too many clients already`, lots of 429s from anthropic in the logs, and users saying replies hang and then die after about 60 seconds. the chat route does roughly this: `prisma.$transaction(async (tx) => { load the conversation; call claude with streaming; pipe the stream to the client; save the assistant message })`. no retry logic except whatever the sdk does by default, and no per-user limits. what happened and what do we change, in order? write it to diagnosis.md
