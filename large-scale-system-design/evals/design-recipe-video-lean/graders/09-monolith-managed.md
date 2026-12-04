---
type: llm
focus: trace
weight: 1
---

design.md proposes a modular monolith on managed services suited to a 3-engineer team, rather than several microservices. A background worker process or a small function from the same codebase (for example one triggered by an upload event) still counts as a monolith.
