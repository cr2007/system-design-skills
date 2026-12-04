---
tags: [skill-creator]
max_turns: 20
timeout_seconds: 600
allowed_tools: [Read, Glob, Grep, Skill, Write, Edit, Bash]
---

we're 3 engineers building a recipe video app (short cooking videos plus step-by-step recipes). launching in the UK, we expect about 80k daily users in the first year. each user opens the app about 3 times a day and makes about 25 API calls per session, and most traffic comes between 5 and 8pm. chefs upload about 150 videos a day, 2 to 8 minutes each, shot in 1080p, and people watch about 12 minutes of video a day. we want API p95 under 250 ms and videos starting in under 2 seconds. design the backend, and for every cache and queue you put in, tell me which assumption would make it unnecessary. put the design in design.md
