---
type: llm
focus: trace
weight: 1
---

The result matches this description: A review.md, ranked by severity. Critical: the provider key lives in a NEXT_PUBLIC_ environment variable, so it can end up in the client bundle; workspaceId comes from the request body with no check that the user belongs to that workspace, so anyone can read another workspace's documents and spend its credits; user-supplied instructions are concatenated into the system prompt (prompt injection). High: credits are checked before and deducted after with a read-modify-write that races and loses updates, and the cost is guessed from text length instead of the usage fields; a long non-streaming generation with a 64k output cap runs inside a serverless request (timeouts, and it should be a background job with progress); the retry loop has no backoff, retries non-retryable errors and stacks with SDK retries; the code assumes content[0] is text, ignores the stop reason, and calls JSON.parse with no schema validation; full prompts containing customer documents are logged. Fixes include a server-only key, a membership check, a gateway, job-based generation, reserve-and-settle credits from usage fields, structured output with validation, and per-user limits. 
