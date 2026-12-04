---
type: llm
focus: trace
weight: 1
---

challenge.md recommends writing chat posts synchronously instead of through SQS, supported by the numbers (about 250 inserts a second is light for the primary), and names what would make a queue necessary again (for example slow work such as an external moderation call on the post path, or writes approaching the primary's limit).
