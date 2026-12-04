# Challenging a design

AI products attract components: a vector database, a semantic cache, an agent framework, a workflow engine, a model router, a message broker. Each one is easy to justify in general and costly to run in particular. The test of a design is what it can leave out. Every component beyond the baseline has to earn its place with a stated reason: the assumption it rests on, and the measurement or condition that would make it unnecessary.

Use this file in three situations:
- **Challenge mode:** the user hands you a design (theirs or one you proposed earlier) and asks what can go, often with a latency target and a traffic pattern.
- **Your own designs:** run the test on every design before writing it up (workflow step 12), and list what you left out.
- **Decide mode:** "do we need Pinecone?", "should we cache answers?", "do we need a queue for this?"

When the user asks about particular components, answer for each of them, baseline or not. Where the answer is "needed at any realistic traffic", still give the threshold below which it wouldn't be.

## The baseline

Without having to justify them, every design gets:
- One app on a managed platform, streaming model replies where users watch them arrive
- One Postgres database with pooled connections, with pgvector in it if there's retrieval
- Object storage for uploads
- A gateway module for model calls: a file in the app, not a separate service
- A jobs table for background work
- A usage ledger
- The hosted model and embedding APIs the product calls

Anything beyond that has to earn its place. So do the baseline parts the product doesn't need.

## The necessity test

For each component beyond the baseline, write one row:

| Question | Example answer for a semantic cache |
|---|---|
| What job does it do? | Answers repeated questions without a model call |
| Which kind of job is that? | Latency, capacity, cost, protecting a rate-limited provider, decoupling, isolation, or a function nothing else provides |
| What assumption does it rest on? | At least a quarter of questions repeat closely enough to share an answer |
| Do the numbers support that assumption? | Logs show 4% near-duplicates, mostly across different workspaces, which can't share answers |
| Verdict | Keep, cut, defer (with a trigger), or replace with something smaller |
| Flip point | "Revisit if the repeat rate within one workspace passes about 25% on documents that rarely change" |
| What does it cost to keep? | Wrong or stale answers, a cross-tenant leak if the key misses the workspace, one more system to run |

**State the assumption as a number when the job is latency, capacity, cost or quota.** When the job is functional, state the observable condition instead: the model must choose tools across steps, data can't leave your infrastructure, a provider only reports back by webhook. Don't invent a number and present it as fact, and don't drop a number the decision needs either: when a figure is an estimate (a price, a hit rate, a growth rate), state it as an assumption, give a range, and say which measurement would settle it. If you can state the reason neither as a number nor as a condition, the component has no stated reason to exist: cut it.

Keep the job types apart. A component that isn't needed for latency may still be needed for cost or for quota.

## Latency budgets for AI paths

Work from the target inwards, and find where the time goes. On most AI paths, the model takes almost all of it:

| Step | Rough time (measure yours) |
|---|---|
| Auth, loading context from the database | A few to tens of milliseconds |
| A cold start on serverless, when one happens | Hundreds of milliseconds to several seconds (`hosting.md`) |
| Embedding the query (a network call to an embedding API) | About 100 to 300 ms |
| Vector search with an approximate index | About 10 to 50 ms |
| Model time to first token | About 0.5 to 2 seconds; more for long prompts, large models or reasoning |
| Generating the reply | Output tokens ÷ tokens per second: 600 tokens at 50 to 100 a second is 6 to 12 seconds |

Consequences:
- **Speeding up anything other than the model call saves little latency.** Shaving 30 ms off vector search doesn't change a 2-second time to first token. That's a statement about latency only: a cache can still pay for itself on cost or quota, so check those separately.
- **What moves the budget:** streaming (the user reads while it generates), a smaller or faster model for the step, shorter prompts, prompt caching of a long stable prefix (it cuts time to first token as well as cost), and fewer sequential model calls. An agent that makes 4 calls one after another at 2 seconds each takes 8 seconds before anything else. A step that needs the whole answer before showing anything (a check that runs before display) removes streaming altogether: the user waits for the full generation.
- **Cold starts hit the tail.** If they happen on more than a few percent of requests, they land in the p95. Keep a warm instance for interactive paths, or move them to a platform without cold starts.
- **Set targets per type of path.** Time to first token for streamed chat; total time for short sync calls (classification within about a second); completion time plus progress updates for background jobs.

## When a response cache earns its place

A response cache (exact or semantic) serves a stored answer instead of calling the model. Unlike most caches, it can return a wrong answer, so all of these must hold:
1. **Questions repeat.** The measured repeat rate is high enough to matter, within the scope that can share an answer.
2. **The answer depends only on what's in the key:** same tenant, or public content; same document versions; same permissions as the asker; no personal context.
3. **A slightly wrong or stale answer is acceptable** (`llm-gateway.md`).
4. **The saving matters:** those calls are a real share of cost, or of latency that streaming doesn't already hide.

It's unnecessary when any of these fails: answers draw on private documents that change, each tenant's questions rarely repeat, correctness matters more than cost, or streaming already meets the latency target and cost is fine.

Smaller replacements:
- **Provider prompt caching** of the stable prefix (system prompt, tool definitions, shared context). It cuts cost and time to first token, and it can't serve a wrong answer. It helps only when the prefix is long and stable: retrieved chunks that change with each question can't be cached.
- **Exact-match caching of deterministic work,** keyed by a hash of the input plus the model and prompt version: embeddings of unchanged text, classifications of identical inputs. Storing a chunk's embedding next to its content hash is a column, not a service.
- **Storing results.** A summary generated once and read many times is data. Save it in the database: no cache needed.
- **Nothing.** If the numbers show no need, say so. Not every cut needs a replacement.

## When a dedicated vector database earns its place

Size it first. Raw vectors take vectors × dimensions × 4 bytes for float32: a million chunks at 1,536 dimensions is about 6 GB. Search stays fast while the index fits in memory, and pgvector's HNSW index keeps its own copy of every vector plus neighbour lists. From about 1,000 to 1,900 dimensions that's one 8 KB page per vector, so the index alone is about 8 KB ÷ (4 bytes × dimensions) times the raw size: about 2× at 1,024 dimensions and about 1.3× at 1,536. The table holds another copy, which doesn't need to stay in memory. Half-precision vectors (`halfvec`) halve the vector size and let more vectors share a page; models that support shorter embeddings cut it further. Check real sizes with `pg_relation_size`.

It earns its place when:
- The index no longer fits comfortably in the database's memory, and a bigger instance, half-precision vectors or shorter embeddings won't fix it
- Query latency or recall, with the tenant filters you need, misses the target after tuning the index
- Index builds or ingestion slow down the app's ordinary queries, and a separate Postgres instance for vectors hasn't fixed it. (A read replica takes search reads off the primary, but index builds and ingestion writes still run on the primary.)
- You need something pgvector can't do well at your size, such as hybrid search over a very large corpus

It's unnecessary when the corpus fits in memory with room to grow and queries meet their target. Keeping vectors in Postgres keeps chunks, tenant filters, permissions and deletion in one transactional database: a tenant filter in SQL, or row-level security, is simpler and safer than syncing permissions to a second store (`rag-pipelines.md`).

## When a queue or workflow engine earns its place

Any one of these is enough for async work:
1. **Duration:** the model work can outlast the request or the platform's function limit (long generations, multi-step pipelines, agents).
2. **Retry independence:** it must finish even if the user leaves or the provider is down for minutes.
3. **Quota pacing:** bursts would exceed the provider's rate limits, so the work has to wait its turn (`llm-gateway.md`).
4. **Fan-out:** one action creates many model calls (embedding 5,000 uploaded documents).
5. **Bursts users will wait for:** a summary can arrive in two minutes; a chat reply can't.

It's unnecessary when none of these holds: for example, a single streamed reply fits comfortably inside the platform limit and stays within quota, or a short call (classification, extraction from a paragraph) returns within the user's patience.

Start with the jobs table. A hand-rolled step table is fine for two or three steps. A workflow engine (Inngest, Trigger.dev, Temporal) earns its place when step tracking, waits, fan-out and per-tenant concurrency get complicated (`ai-jobs-and-agents.md`). A broker such as Kafka almost never does in a small team's AI SaaS: several independent consumers of the same high-volume events is a large-scale problem.

## Other components

| Component | Earns its place when | Unnecessary when |
|---|---|---|
| Agent framework or multiple agents | The task needs open-ended tool choice over several steps | A fixed sequence of one to three calls does the job: write it as ordinary code |
| A second generation provider | Measured outages or rate limits of one provider break your availability target, or another provider is clearly better or cheaper for a task | One provider, with a fallback model, meets the target |
| A gateway service or proxy | Several apps or teams share keys, budgets and logs, or you route across several providers and want that done centrally (`llm-gateway.md`) | One app and one provider: a module is enough |
| Self-hosted GPUs | Steady high volume makes them cheaper, you need an open or fine-tuned model, data can't leave your infrastructure, or latency needs it (`hosting.md`) | Hosted APIs meet cost, quality, data and latency needs |
| Redis for limits and counters | Postgres counters show lock contention | Postgres counters keep up |
| Separate services | A part needs different hardware or scaling (GPU inference, a real-time voice gateway, long-running workers), or fails in ways that would take the rest down | Load is uniform and failures are contained |

## Don't over-correct

Removing things is not the goal. The goal is that whatever stays is there for a stated reason. Some parts protect money and data rather than carrying load, so they stay at any size:
- The gateway module, with timeouts, retries, a concurrency cap and per-tenant limits
- Spend caps, and metering from the provider's usage fields
- Tenant filtering on retrieval, enforced on the server
- Validation of structured output
- Async processing for long generation

A challenge also asks what the numbers demand that the design lacks: a concurrency cap for bursts that would exceed the provider quota, prompt caching for a long shared prefix, a spend cap before an agent loop. And it reports defects found on the way, such as a cache that leaks across tenants or retries with no timeout. Rank those first, by severity.

A component you cut today may come back. Give it a trigger, so the team knows what to watch.

## Worked example: a meeting-notes app

**The proposal:** Pinecone for searching past meetings; a Redis semantic cache in front of "summarize this meeting"; Temporal running the post-meeting pipeline (finalize the transcript, summarize, extract action items, email); a multi-agent framework for the summary; Kafka for product events.

**The target and the traffic:** 5,000 users, about 1,000 meetings a day. Transcripts are produced live during each meeting. Meetings end in clusters on the hour and half hour: in the worst case, about 150 end in the same minute. Summaries within 3 minutes of a meeting ending. Search p95 under 1 second. Each meeting produces about 30 chunks of 1,024-dimension embeddings.

**Latency budget for search:** query embedding about 200 ms plus vector search about 50 ms, well inside 1 second. Nothing in front of search is needed for latency.

| Component | Assumption it rests on | Holds? | Verdict |
|---|---|---|---|
| Pinecone | The vectors won't fit in Postgres | Not yet. 30,000 chunks a day × 4 KB is about 120 MB of raw vectors a day (about 45 GB a year). At 1,024 dimensions the HNSW index takes about one 8 KB page per vector, about 240 MB a day | pgvector now. Flip point: the index passes about half the database's memory, leaving the rest for other tables, connections and the operating system; with 64 GB, after about 4 to 5 months. First move then: half-precision vectors, which fit three to a page at 1,024 dimensions and cut the index to about a third; then a bigger instance, a separate Postgres instance or a dedicated store |
| Semantic cache for summaries | The same summary is requested repeatedly | No. Each meeting is summarized once; later reads fetch the stored result | Cut. Store the summary as data |
| Multi-agent framework | The summary needs open-ended tool use | No. It's a fixed sequence: one call with structured output gives the summary and action items | Cut. Flip point: users start asking the notes questions that need tools |
| Temporal | The pipeline needs durable steps, waits and retries | Partly. It needs checkpoints and retries, but with the summary and action items in one call it's 3 linear steps at 1,000 a day, which a step table handles | A jobs table plus a `job_steps` table for checkpoints (`ai-jobs-and-agents.md`). Trigger for an engine: branching, long waits or per-tenant concurrency get complicated |
| Kafka | Several consumers need the same events | No | Cut. Events go to the warehouse in batches |

**What the numbers demand that the design lacks:** 150 summaries can exceed the provider's rate limits, so add a concurrency cap in the gateway and let the jobs table queue the rest. Whether the cap delays anyone depends on how tightly meeting ends cluster. At about 30 seconds each and 20 at a time, capacity is 40 summaries a minute. In the worst case, 150 in the same minute clear in about 4 minutes (7.5 rounds of 30 seconds), and the last fifth miss the 3-minute target. Spread evenly over five minutes (30 a minute), nothing waits. So measure the clustering first; then raise the cap if the quota allows, or agree a 4-minute target for the worst minute.

**Measure these first:** how tightly meeting ends cluster; the provider rate limits on your plan; real summary latency for a 60-minute transcript; index size per month with `pg_relation_size`.

## Presenting a challenge

Use output template F in `output-formats.md`. Lead with the verdict and the one or two assumptions everything hinges on. Give every component a row, kept or not, with a flip point. Show the arithmetic, and end with what to measure first, since a challenge is only as good as the numbers it uses.
