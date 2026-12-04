---
type: llm
focus: trace
weight: 1
---

challenge.md shows that because the citation check runs before the answer is shown, nothing streams: the first visible token waits for the router call, the whole 300 to 500-token answer and the check call, so the 2.5 s first-token target is missed, not just at risk. It recommends a fixed code path with one streamed answer call, with citation checks done in code (for example cited chunks must be in the retrieved set) or after streaming. Keeping a fast router or query-rewrite step before retrieval passes if the answer shows it still fits the budget.
