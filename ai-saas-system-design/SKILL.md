---
name: ai-saas-system-design
description: Design, review, challenge and troubleshoot backend architecture for AI SaaS products (apps built on LLM APIs such as Claude, OpenAI or Gemini, or on self-hosted models) for solo developers and small teams. Covers classifying AI actions (streamed chat, background generation, agent runs, batch jobs), hosting including GPU inference, one gateway for model calls (rate limits, 429 retries, timeouts, fallbacks, prompt caching), streaming through serverless, durable AI jobs and agents, RAG and vector search with tenant isolation, token metering and usage billing, workers, queues, connection pooling and webhooks. Use this skill whenever the user builds or fixes an AI app, chatbot, copilot, RAG or agent backend, asks how to architect an LLM product, hits provider rate limits or runaway token costs, plans credits or usage billing, asks whether they need a vector database, semantic cache, queue or agent framework, or compares Vercel, Lambda, Railway, Modal or GPU hosting, even if they never say system design.
---

# AI SaaS System Design

Design, review, challenge and troubleshoot the backend of an AI SaaS product the way small teams actually ship one. An AI SaaS is an ordinary SaaS with one unusual dependency at its center: model calls that are slow, billed per token, rate-limited, sometimes unavailable, and non-deterministic. The method starts from how each action gets processed, then designs everything around that dependency: the model-call layer, streaming, background AI work, retrieval, the database, usage billing and webhooks. Every component has to earn its place with a stated assumption (a number where the job is latency, cost or quota), and every design says what it left out.

## Scope

This skill is for solo developers and small teams shipping AI features on hosted model APIs (the common case) or on self-hosted open models. The same principles hold for larger organizations with small adjustments.

The references don't cover model training or fine-tuning pipelines, prompt-writing technique, evaluation methodology beyond the architecture it needs, CI/CD, data-protection regimes (HIPAA, GDPR and similar: flag them, don't design them), or large-scale distributed systems. If a request depends on those, use general knowledge and say plainly that part sits outside this method.

When a design outgrows small-team scale (millions of users, sharding, event streams, CDN-heavy media delivery, feeds and recommendations, multiple regions), use the `large-scale-system-design` skill for those parts when it's available, and keep this skill for the model-call side.

For exact provider API code, parameters, prices and rate-limit numbers, rely on the provider's current docs (for Claude, the `claude-api` skill when it's available). Those details change faster than architecture, and a design that hardcodes them goes stale.

## Choose the mode

| The user... | Mode | Output template |
|---|---|---|
| is building something new and asks how to structure it | Design | A: design doc |
| has something broken, slow, expensive or failing under load | Diagnose | B: diagnosis |
| shares an existing design, diagram or code to check | Review | C: review |
| wants a design challenged: what can go, which assumption each vector store, cache, queue or framework rests on, often against a latency target and a traffic pattern | Challenge | F: challenge |
| asks one specific question ("pgvector or Pinecone?", "do I need a queue for this?") | Decide | D: decision |

Pick the lightest mode that answers the request. A one-line question deserves a short decision, not a twelve-section design doc.

## Workflow

### 1. Gather context without interrogating

Look in the conversation, repository and files first. Find out:
- What the product does, and every action users or external systems take
- Which actions involve a model, and what kind: chat, one-shot generation, extraction or classification, retrieval over customer data, agents with tools, or media (speech, images, video)
- How models are accessed: hosted APIs (which providers) or self-hosted models, and whether there is a fallback
- Rough tokens per action and actions per user per day, if known. The cost model depends on them
- The pricing model: flat subscription, tiers with quotas, credits, or usage-based
- Tenancy: individual users, or business workspaces whose data must never mix
- Traffic shape, the existing stack, team size, appetite for operations work, and hard constraints (latency, budget, data sensitivity)

If a missing answer would change the design, ask up to three focused questions. Otherwise, write your assumptions into the output and carry on. Most people want a draft to react to, and a design with its assumptions written down is easy to correct.

Work with the stack they already have, adding pieces where needed rather than proposing a migration. In Review or Diagnose mode on a codebase, read the relevant code before concluding anything: route handlers, model client setup, prompt construction, database client setup, job definitions, webhook endpoints and platform config.

### 2. Classify every action

Read `references/processing-modes.md`.

Label each action **sync**, **sync-streamed**, **async-internal** or **async-external**. A model call is never just a function call: it's a slow, metered call to an outside service. So for each one, ask whether the user watches it happen (sync-streamed), waits briefly for it (sync, only for short calls such as classification), or doesn't need to watch at all (async).

### 3. Split into services and choose hosting for each

Read `references/hosting.md`.

Choose the hosting type service by service, including where inference runs: a hosted API (no GPUs to manage) or self-hosted GPUs (serverless GPU or dedicated). Check every path that calls a model against the platform's function duration limit, because model latency is the most common reason AI backends hit it.

### 4. Design the model-call gateway

Read `references/llm-gateway.md`.

Route every model call through one internal module. For that module, specify: timeouts that sit below the platform limit, the retry policy (what's retryable, honoring `retry-after`, no retries stacked across layers), a concurrency cap and per-tenant rate limits that fit inside the provider's quota, fallbacks, which model handles which task, the prompt-caching layout, output validation, and how usage is captured and logged.

### 5. Design the streaming paths

Skip this step if nothing is sync-streamed. Otherwise read `references/streaming.md`.

For each streamed action, name how the stream reaches the browser, when the message is saved, what happens when the user disconnects or presses stop, and how long the stream can run compared with the platform limit.

### 6. Design background AI work and agents

Skip this step if nothing is async-internal. Otherwise read `references/workers-and-queues.md` for the base pattern, and `references/ai-jobs-and-agents.md` for multi-step pipelines, agents, fan-out and provider batch APIs.

For each job, name where the worker runs, the queue, the trigger, claiming, step checkpoints, retries, the concurrency limit, budget caps, and how the user is told the job is done.

### 7. Design retrieval

Skip this step if there's no retrieval or search over customer data. Otherwise read `references/rag-pipelines.md`.

Name the ingestion pipeline, the vector store, how tenants are isolated, how documents are re-indexed and deleted, and how the embedding model version is tracked.

### 8. Protect the database

Read `references/databases-and-pooling.md`.

Check the request and query shape and the connection management. Above all, check that no connection or transaction is held open while waiting on a model.

### 9. Meter usage and control cost

Read `references/usage-and-billing.md`.

Specify the usage ledger, the checks made before each call, how estimated cost is reserved and then settled with actual usage, per-tenant caps, how usage reaches the billing provider, and a rough cost for each key action.

### 10. Integrate external services

Read `references/webhooks.md`.

Cover payments and credit purchases, media providers that call back (transcription, image or video generation), and providers you have to poll instead (most batch APIs).

### 11. Walk the failure modes

For every flow, ask the core questions. What if a step dies halfway, runs twice, arrives out of order, takes longer than the platform timeout, or gets 100 times the usual volume? What if the user closes the tab straight after paying?

Then ask the AI-specific ones:
- The provider returns 429s, or goes down for 20 minutes. What do users see, and what piles up?
- One tenant uploads 10,000 documents, or scripts 1,000 requests a minute. Does everyone else slow down?
- An agent loops, or a prompt produces a huge output. What caps the cost?
- The stream drops at 80%. Is the reply lost? Is it still billed? Can it resume?
- The model returns malformed output, truncated output or a refusal. What does the code do?
- A document or user message contains instructions aimed at the model. What can it make the system do?
- A retrieval query runs without a tenant filter. Could one customer see another's data?
- The model you depend on is deprecated or changes behavior. How do you switch safely?

Write the answers into the output. AI features usually work in the demo; this pass is where the production problems show up.

### 12. Challenge your own design

Read `references/challenging-a-design.md`.

Before writing anything up, run the necessity test on every component beyond the baseline (one app, one Postgres with pgvector if needed, object storage, a gateway module, a jobs table, a usage ledger). For each, name the job it does, the assumption it rests on (a number when the job is about latency, cost or quota; otherwise an observable condition; label estimates as assumptions rather than inventing or dropping them), and the flip point: what would make it unnecessary. The model usually dominates the latency budget, so speeding up anything else rarely helps latency; judge caches on cost and quota as well. Cut or shrink what the numbers don't support, then check what the numbers demand that the design lacks. Record why each kept component is there, and what you left out. In Challenge mode this test is the whole task: apply it to the user's design, against their latency target and traffic pattern.

### 13. Write the output

Read `references/output-formats.md` and use the template for the mode. For a filled-in AI design doc, see `references/examples/support-assistant-saas.md`.

## Principles

These come from how production AI apps actually fail. Hold to them, and explain the reasoning to the user whenever one shapes a recommendation.

1. **Start simple, and name the upgrade trigger.** Use pgvector before a dedicated vector database, a jobs table before a workflow engine, and one provider before multi-provider routing. Then say which observable signal means it's time to move on. Infrastructure adopted early costs a small team operations work every day.
2. **Decide per service.** "The app is on Vercel" is not a design. Say where each service runs, including where inference runs, and why.
3. **Treat every model call as a slow, metered, rate-limited external call.** Give it a timeout, retries and a fallback. Never make the wait hold something scarce: a database connection, a transaction or a lock.
4. **Send every model call through one gateway.** A single module applies limits, retries, fallbacks, metering and logging. Changing models, adding a fallback or attributing cost then touches one file instead of thirty.
5. **Remember that all your customers share your provider quota.** Without a concurrency cap and per-tenant limits, one heavy tenant or one spike uses up the quota for everyone. Give interactive traffic priority over background work.
6. **Check before you spend, and record after.** Check quota or credits before a call, record actual usage from the provider's usage fields afterwards, and cap spend per request, per tenant and per day.
7. **Give async AI work the full loop, plus checkpoints.** That means a trigger, claiming, retries and telling the user. Also save the output of each expensive step, so a retry resumes the work instead of paying for it again.
8. **Treat model output and retrieved content as untrusted input.** Validate structured output against a schema, apply the tenant filter on the server, and never let text in a prompt grant permissions a tool wouldn't otherwise have.
9. **Caching improves things; it doesn't fix them.** Prompt caching cuts the cost and latency of repeated prefixes. It's not a plan for capacity or rate limits.
10. **Make the webhook the source of truth for payments, and treat incoming webhooks as untrusted and messy.** Verify the signature, store the event, acknowledge quickly, process asynchronously, and expect duplicates and any order.
11. **Local is not production.** Cold starts, function duration limits, proxies that buffer responses, and provider rate limits don't show up on a laptop with one user. Call out which paths need testing after deployment.
12. **Every component earns its place.** For each vector store, cache, queue, framework or service, name the job it does, the assumption it rests on (with a number wherever the job is about latency, cost or quota), and what would make it unnecessary. A design that can't say what it left out, and why, is a shopping list.

## Naming platforms and providers

Name platforms, providers and products (Vercel, Lambda, Railway, Fly.io, Modal, pgvector, Pinecone, Inngest, Stripe and so on) as examples of a category, so the user can map the idea onto whatever they use. Keep the design provider-neutral unless the user's stack already commits them to a vendor.

## Reference map

| File | Read it when |
|---|---|
| `references/processing-modes.md` | Always, for step 2 |
| `references/hosting.md` | Choosing where services and inference run; cold starts, timeouts, GPUs |
| `references/llm-gateway.md` | Any model call: limits, retries, fallbacks, caching, validation, logging |
| `references/streaming.md` | Any streamed reply, a stop button, reconnects, real-time voice |
| `references/workers-and-queues.md` | Any background job, cron or queue |
| `references/ai-jobs-and-agents.md` | Multi-step AI pipelines, agents, fan-out, provider batch APIs |
| `references/rag-pipelines.md` | Retrieval over customer data, embeddings, vector stores |
| `references/databases-and-pooling.md` | Any database access, especially from serverless; "too many connections" errors |
| `references/usage-and-billing.md` | Token costs, quotas, credits, usage billing, abuse |
| `references/webhooks.md` | Payments and any provider that calls back |
| `references/challenging-a-design.md` | Step 12; Challenge mode; AI latency budgets; "do we need a vector database, semantic cache, queue or agent framework?" |
| `references/output-formats.md` | Step 13, in every mode |
| `references/examples/support-assistant-saas.md` | You want to see a complete AI design doc |
