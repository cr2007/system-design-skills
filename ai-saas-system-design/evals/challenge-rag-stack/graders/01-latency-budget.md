---
type: llm
focus: trace
weight: 1
---

challenge.md lays out the latency budget for a question with the given numbers (about 180 ms embedding, 35 ms search, 1.4 s model time to first token, roughly 1.6 to 2 s in total once app overhead is allowed for, against the 2.5 s target) and states that the model takes most of it.
