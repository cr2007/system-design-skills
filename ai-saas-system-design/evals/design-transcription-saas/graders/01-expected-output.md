---
type: llm
focus: trace
weight: 1
---

The result matches this description: An architecture.md design doc that classifies each action (upload, transcription, LLM summary, email, billing) by processing mode; keeps the upload request fast and moves transcription and summarization off the request because of Vercel function limits; handles the transcription provider's webhook and Stripe webhooks with signature verification, store-then-acknowledge, idempotency, out-of-order tolerance and reconciliation for missed callbacks; routes LLM calls through one gateway with timeouts, retry policy and concurrency limits; checkpoints the transcript so a failed summary or email doesn't re-pay for transcription; meters transcription and token cost per clinic against the subscription; uses Supabase's pooled connection without holding connections during model calls; lists failure modes and upgrade triggers; and flags patient-call data (health privacy compliance) as outside the method. 
