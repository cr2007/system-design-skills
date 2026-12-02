---
tags: [skill-creator]
max_turns: 20
timeout_seconds: 600
allowed_tools: [Read, Glob, Grep, Skill, Write, Edit, Bash]
---

solo founder here. building a SaaS for dental clinics — they upload recorded patient phone calls (mp3, usually 5-40 min), we send them to a third-party transcription API which calls us back with a webhook when the transcript is ready, then we generate a summary with an LLM and email it to the clinic manager. billing is monthly via stripe subscriptions. i'm on next.js + vercel + supabase postgres. how should i architect the backend so it doesn't fall over? want something i can actually run alone. write it up as architecture.md
