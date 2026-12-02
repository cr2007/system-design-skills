---
type: llm
focus: trace
weight: 1
---

The result matches this description: A diagnosis.md that explains how the three symptoms feed each other: wrapping the streamed model call in a Prisma transaction holds a database connection for the whole stream, exhausting RDS connections; with no concurrency cap or per-user limits, 400 users share one provider quota, producing 429s that SDK retries amplify; and the ~60-second deaths match a function duration limit or timeout mismatch. It ranks the causes with a way to confirm each (pg_stat_activity, 429 rate and retry-after headers, function logs). It orders the fixes: restructure the route (load, release, stream, then save in a short write), add a pooler such as RDS Proxy, set the function duration and SDK timeout deliberately, add a global concurrency cap and per-user rate limits, retry with backoff that honors retry-after on one layer only, show a busy or queued state, consider a fallback model, and save partial replies. It suggests prevention such as load testing and alerts on 429 rate and connection count, and does not propose caching as the fix. 
