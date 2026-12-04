# Example: a filled-in AI design doc

The request: *"We're two developers building an AI support assistant for small companies. Each company (a workspace) uploads its help-center articles and PDFs. We give them a chat widget to embed on their own site, and it answers their customers with citations. Every night we want a report suggesting new articles, based on questions the bot couldn't answer. Plans include a monthly message quota, and workspaces can buy credit top-ups through Stripe. We're on Next.js, Vercel, Supabase Postgres and the Claude API. About 150 workspaces; the biggest has around 20,000 chats a month."*

---

# Support assistant: architecture

## Summary
One Next.js app on Vercel serves the dashboard, the public chat endpoint and the job endpoints. Supabase Postgres, with pgvector and accessed through the pooled connection string, holds all state, including the document chunks and a `jobs` table used as the queue. Every model call goes through one gateway module, which enforces per-workspace quotas and a global concurrency cap, retries with backoff, records usage, and falls back to a second model on overload. Chat replies stream from Vercel functions, and no database connection is held while they stream. Indexing runs as background jobs, and the nightly report uses the provider's batch API at about half price.

## Assumptions and constraints
- Two developers; minimal operations work; cost-sensitive
- The chat widget is public: anonymous visitors on customers' sites can call it (the biggest new risk)
- Workspace documents are confidential, so one workspace's content must never appear in another's answers
- Typical chat answer: about 2,000 tokens of cached system prompt, about 3,000 tokens of retrieved chunks and history, and about 400 tokens of output (assumption: measure once live)
- No data-residency requirements stated (assumption: confirm)
- Chat widget availability target 99.5% a month, about 3.6 hours of downtime (assumption: confirm with pilot customers)
- Chat time to first token under 2.5 seconds at p95, measured at the server (assumption)
- Repeated questions: assumed under 10% of a workspace's questions (assumption: measure from logs once live)

## Actions and how they're processed
| Action or event | Mode | Why |
|---|---|---|
| Visitor asks a question in the widget | Sync, streamed | They watch the answer appear; a query-rewrite call, one retrieval, then one streamed answer call |
| Admin uploads a PDF or connects a help center | Async-internal | Extracting, chunking and embedding take minutes; the dashboard shows progress |
| Help-center article updated (connector webhook) | Async-external | Verified, stored, then re-indexed by a job |
| Nightly "suggested articles" report | Async-external (batch API, polled) | Nobody is waiting; batch pricing is about half |
| Workspace buys a credit top-up | Async-external, plus an optimistic sync path | The redirect adds credits quickly; the Stripe webhook is the source of truth |
| Plan renews or changes | Async-external | Only the Stripe webhook knows |

## Services
| Service | Responsibility | Hosting type | Example platform | Why |
|---|---|---|---|---|
| Dashboard and API | Admin UI, uploads, settings | Serverless functions | Vercel | Low, spiky traffic |
| Chat endpoint | Retrieval plus a streamed answer | Serverless functions, duration limit raised | Vercel | Streams finish in seconds to tens of seconds; no long work happens here |
| Job worker | Indexing, batch submission and polling, webhook processing | Endpoints in the same app, called by cron | Vercel cron every minute | Each step fits the function limit; no separate service needed yet |
| Database and vectors | State, chunks, embeddings, queues, usage ledger | Managed Postgres with pgvector, pooled | Supabase | One system, one backup; tenant filtering by joins and row-level security |
| Inference | Answers, query rewriting, report generation | Hosted API | Claude API | No GPUs to run |
| Embeddings | Chunk and query embeddings | Hosted API | An embeddings API (Voyage AI or OpenAI, for example) | The Claude API has no embeddings endpoint |
| File storage | Uploaded originals | Object storage | Supabase Storage or S3 | Functions have no durable disk |

## Data flow
```mermaid
flowchart LR
  V[Visitor on a customer site] --> W[Chat widget]
  W --> CH["/api/chat (streaming)"]
  A[Workspace admin] --> APP["Dashboard and /api"]
  APP --> OS[(Object storage)]
  APP --> DB[("Postgres + pgvector, pooled")]
  CH --> DB
  CH --> GW[Model gateway module]
  CRON["Cron, every minute"] --> JOBS["/api/jobs/process"]
  JOBS --> DB
  JOBS --> OS
  JOBS --> GW
  GW --> LLM[Claude API]
  GW --> EMB[Embeddings API]
  ST[Stripe] -- webhooks --> WH["/api/webhooks/stripe"]
  HC[Help-center connector] -- webhooks --> WH2["/api/webhooks/helpcenter"]
  WH --> DB
  WH2 --> DB
```

## Model-call gateway
- **Models:** a mid-size model (Claude Sonnet, for example) answers chats; a small model (Claude Haiku, for example) rewrites queries and decides when a question went unanswered. Model IDs live in config, pinned per task.
- **Timeouts:** 45 seconds per chat attempt, inside a 60-second function limit; the SDK's default timeout is overridden.
- **Retries:** one quick retry on overload or 5xx for chat, then the fallback model; job retries are owned by the jobs table, with SDK retries set to zero there so they don't stack.
- **Concurrency:** a global cap on in-flight chat calls, kept in Postgres with atomic increments, set below the provider's limit; background jobs yield when the remaining-quota headers drop below 20%.
- **Per-workspace limits:** messages per month from the plan, plus a burst limit per minute.
- **Per-visitor limits:** 10 messages a minute and 50 a day for each visitor ID and IP, because the widget is public.
- **Prompt caching:** system prompt and answer rules first, marked for caching; retrieved chunks, history and the question after.
- **Validation:** check the stop reason. A truncated answer is saved as incomplete; a refusal shows a polite handoff ("I can't help with that; here's how to reach the team").

## Streaming
- SSE from `/api/chat`. A placeholder assistant message is saved before the call, and the final text, usage and citations are saved afterwards, each in a short connection.
- When the visitor closes the widget, the provider call is cancelled. Chat answers are short, so no resumable pattern is needed.
- Worst case is about 45 seconds, under the 60-second limit.

## Background AI work
- **Indexing:** parent job per document, then child jobs of 50 chunks each, embedded in one call per batch. At most two indexing jobs run per workspace at a time, so one large upload can't starve others. Progress shows as "312 of 940 chunks indexed".
- **Nightly report:** a job collects the day's unanswered questions per workspace, submits one batch with `custom_id = workspace:date`, and a poller checks it every 10 minutes. Results are applied idempotently by `custom_id`. Admins get an email digest.
- **Webhook events:** processed from `webhook_events` by the same worker.

## Retrieval
- Chunks carry `workspace_id`, `document_id`, `version`, `chunk_index`, `content_hash` and `embedding_model`.
- Every search query includes `WHERE workspace_id = :ws`, with the workspace resolved on the server from the widget's public key and the allowed origin. Row-level security on the chunks table is a second layer.
- An HNSW index on embeddings and an index on `workspace_id`. Keyword search runs alongside vector search (hybrid), because product names and error codes matter in support.
- Deleting a document deletes its chunks in the same transaction. An embedding model change triggers a backfill job into a new column.

## Database access
- No connection is held during model calls or streams.
- One client per function instance, using the pooled connection string; migrations use the direct one.
- Ingestion writes are batched, so a 20,000-chunk import doesn't swamp the pool.

## Usage, cost and billing
- The `usage_events` ledger is written by the gateway from the provider's usage fields.
- Before each chat: check the workspace's quota or credits and reserve the estimate. After: settle the actual cost. A sweeper releases stale reservations.
- A per-workspace daily spend cap pauses the widget, shows "temporarily unavailable" and emails the admin.

| Key action | Model calls | Tokens in (cached) / out | Estimated cost |
|---|---|---|---|
| Chat answer | 1 small + 1 mid-size, plus 1 query embedding | ~5.5k (2k cached) / ~0.4k | Formula: uncached × input price + cached × cache price + output × output price, summed over both calls |
| Index a 50-page PDF | Embedding calls in batches | ~40k embedding tokens | Embedding price × tokens |
| Nightly report (per workspace) | 1, batched | ~20k / ~2k | About half the standard price, via the batch API |

Plug in the current provider prices when filling this in, and compare the estimates with ledger data after the first week.

## External services and webhooks
- **Stripe:** checkout for credit packs and subscription events, verified on the raw body, stored with a unique event ID, then 200 returned. Credits are added through a ledger entry keyed by the payment event. A nightly reconciliation runs against Stripe's API.
- **Help-center connector:** verified, stored and acknowledged; a job re-indexes the changed article. A weekly full sync catches missed events.

## Security and tenant isolation
- Provider API keys stay on the server. The widget uses a public workspace key plus an allowed-origin list.
- Workspace isolation is enforced in the query and by row-level security, and a test asserts that workspace A never retrieves workspace B's chunks.
- Retrieved text is treated as reference material, not instructions. The widget has no tools that act, so prompt injection can at worst produce a bad answer, not an action.
- Logs keep metadata and token counts; raw conversations are kept for 30 days and visible only to that workspace.

## Failure modes
| Scenario | What happens | Mitigation |
|---|---|---|
| Provider overloaded for 15 minutes | Chat calls fail | One retry, then the fallback model; a "busy, try again" message; indexing pauses and resumes |
| A visitor scripts the widget | Tokens burned on one workspace's quota | Per-visitor and per-IP limits, the daily spend cap, origin checks |
| A large customer uploads 5,000 PDFs | Ingestion floods the queue | Per-workspace indexing concurrency of 2; batched writes; progress shown |
| The stream drops mid-answer | Partial reply | Saved as incomplete; the widget offers a retry; the provider call is cancelled |
| Stripe sends the credit event twice | Duplicate insert | Unique event ID; credit ledger keyed by the payment |
| A chunk query misses the workspace filter | Cross-tenant leak | Row-level security blocks it; the isolation test fails in CI |
| The answer model is deprecated | Behavior changes | Model pinned in config; evals run on a stored question set before switching |

## Why each component is here
| Component | Job it does | Assumption it rests on | Flip point |
|---|---|---|---|
| Query-rewriting call (small model) | Turns vague or conversational questions into search queries | Rewriting improves retrieval enough to pay for its time (assumption: check on an evaluation set of real questions). It fits the 2.5-second target: rewrite about 0.8 s, embedding about 0.2 s, search about 0.05 s and the answer's first token about 1 s come to about 2 s | Retrieval scores the same without it on the evaluation set, or the p95 first token passes 2.5 s: drop the call |

Everything else in this design is baseline: one app, Postgres with pgvector, object storage, the gateway module, the jobs table, the usage ledger and the hosted model and embedding APIs.

## Left out on purpose
| Component | Why it isn't needed now | Trigger to add it |
|---|---|---|
| A semantic cache of answers | Repeats are assumed under 10% of a workspace's questions, answers draw on help articles that change, and a wrong cached answer reaches a customer. Prompt caching of the 2,000-token system prompt already cuts cost | All four conditions in `challenging-a-design.md` hold: more than about a quarter of a workspace's questions repeat, on articles that rarely change, the key covers workspace and article versions, the workspace accepts an occasional stale answer, and repeated answers are a real share of model spend |
| An agent framework | Each reply is a fixed sequence of 2 model calls: a small model rewrites the query, retrieval runs, and one streamed call answers. No tool choice | Replies need several tools chosen by the model across steps |
| A second generation provider | One provider with a fallback model covers overload; the 99.5% target allows about 3.6 hours of downtime a month. Embeddings already come from a separate API, with its own timeout and retry in the gateway | Provider incidents that the fallback model can't cover use up more than half the monthly downtime allowance, twice in a quarter |

## Start simple, upgrade when
| Component | Version 1 | Upgrade trigger | Version 2 |
|---|---|---|---|
| Queue | `jobs` table plus cron | Hand-rolled step tracking or per-tenant concurrency getting complicated | A durable execution engine (Inngest or Trigger.dev, for example) |
| Vectors | pgvector in Supabase | Search p95 above about 200 ms, or the HNSW index past about half the database's memory, after tuning the index, half-precision vectors and a bigger instance | A separate Postgres for vectors, then a dedicated vector store, synced from Postgres |
| Gateway | A module in the app | A second provider or central budgets needed | A gateway service or proxy |
| Concurrency cap | A Postgres counter | Lock contention on the counter | Redis |

## Open questions
- Should a workspace's visitors share one quota, or should each widget have its own?
- How long should conversations be kept, and do any workspaces need deletion on request?
