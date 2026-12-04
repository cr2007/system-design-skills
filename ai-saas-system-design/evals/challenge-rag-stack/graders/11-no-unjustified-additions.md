---
type: llm
focus: trace
weight: 1
---

challenge.md's recommended design does not introduce a datastore, vector store, broker, workflow engine, agent framework or separate service that design.md didn't have (for example Temporal, a gateway proxy service, or a second search store) unless it ties it to a specific number or risk in design.md and shows why Postgres, a jobs table or a module in the app can't do the job. A gateway module inside the app, limits, prompt caching and a jobs table don't count as additions.
