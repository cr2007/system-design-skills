---
type: llm
focus: trace
weight: 1
---

design.md, for every cache and queue it includes (the CDN included), names a specific assumption that would make it unnecessary, stated with a number, a measurable threshold or an observable condition. Each flip point must be sound against design.md's own numbers: it names the real reason the component is there, and its removal condition is not already met by the design's own estimates. For example, a transcode job is asynchronous because each job takes minutes, so a flip point based on upload volume alone fails, and an API cache whose removal condition ('peak under X requests a second') already holds at the stated load fails.
