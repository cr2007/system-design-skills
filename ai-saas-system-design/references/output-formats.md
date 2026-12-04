# Output formats

Use the template that matches the mode. Drop a section when it truly doesn't apply (a product with no retrieval has no retrieval section), and say so in one line, so the reader knows the section wasn't forgotten.

Write for the person who will build the system. Every recommendation should carry its reason, tied to their context ("because a 40-minute call transcript can take longer to summarize than Vercel's function limit allows"), not a generic best practice. Mark estimates as estimates, and keep exact prices and rate limits out of the design, or label them with a date: they change.

## A: Design doc

```markdown
# <Product name>: architecture

## Summary
Three to five sentences: what the product does, and the key decisions.

## Assumptions and constraints
Bullets. Mark anything you guessed as an assumption, so the user can correct it.

## Actions and how they're processed
| Action or event | Mode | Why |
(sync / sync-streamed / async-internal / async-external)

## Services
| Service | Responsibility | Hosting type | Example platform | Why |
Include where inference runs: a hosted API, or self-hosted GPUs.

## Data flow
A Mermaid flowchart showing services, the database, queues, the model gateway,
model providers, external providers and webhook paths.

## Model-call gateway
Model for each task, timeouts, retry policy, concurrency cap and per-tenant limits,
fallbacks, prompt-caching layout, output validation, logging.

## Streaming
For each streamed action: transport, when it's saved, disconnect and stop policy,
worst-case duration compared with the platform limit.

## Background AI work and agents
For each job: worker or engine, queue, trigger, claiming, steps and checkpoints,
retries, concurrency, budget caps, how the user is told.

## Retrieval
Ingestion pipeline, vector store, tenant isolation, re-indexing and deletion,
embedding model version.

## Database access
Query and request shape, connection management, no connections held across model calls.

## Usage, cost and billing
Pricing model, usage ledger, checks before the call and settlement after,
caps, billing sync.
| Key action | Model calls | Tokens in (cached) / out | Estimated cost |
State the formula and the prices you assumed, with their date.

## External services and webhooks
For each provider: events, verification, idempotency key, ordering, store-then-acknowledge
pipeline, spike handling, reconciliation. Pollers for providers without webhooks.

## Security and tenant isolation
Where keys live, how tenant data is isolated (retrieval, caches, logs), tool permissions,
prompt-injection exposure, approvals for irreversible actions.

## Failure modes
| Scenario | What happens | Mitigation |
Cover the core cases (dies halfway, runs twice, out of order, exceeds the timeout,
a 100x spike, the user leaves after paying) and the AI cases (provider 429s or an
outage, one tenant flooding the system, a runaway agent, a dropped stream,
malformed or refused output, prompt injection, a cross-tenant leak, model deprecation).

## Why each component is here
| Component | Job it does | Assumption it rests on (a number, or an observable condition) | Flip point (what would make it unnecessary) |
Every component beyond the baseline gets a row: the result of the necessity test
(`challenging-a-design.md`).

## Left out on purpose
| Component | Why it isn't needed now (the assumption: a number where the job is latency, cost or quota) | Trigger to add it |
Components a reader would expect in an AI design like this and won't find: a vector
database, a semantic cache, an agent framework, a workflow engine, a second provider,
a broker. Don't repeat rows from the table below.

## Start simple, upgrade when
| Component | Version 1 | Upgrade trigger | Version 2 |

## Open questions
What you need from the user to firm up the design.
```

## B: Diagnosis

```markdown
# Diagnosis: <symptom in a few words>

## What's happening
Two to four sentences tracing the mechanism, from the trigger to the symptom.

## Likely causes, ranked
1. **<Cause>**: why it fits the evidence. **Confirm by:** <a specific check, log query, header or metric>.
2. ...

## Fixes, in order
Numbered, with the immediate mitigation first and the structural fixes after. For each: what to change and why.

## Preventing it next time
Monitoring, limits, alerts or load tests that would catch it earlier.
```

Walk the path layer by layer (browser, function, gateway, provider; or app, pooler, database; or sender, ingest, queue, worker). AI incidents usually combine several layers: a held connection, a rate limit and a timeout, each making the others worse.

## C: Review

```markdown
# Review: <what was reviewed>

## Verdict
One or two sentences: is it safe to ship, and what has to change first.

## Findings
### Critical (security hole, cross-tenant data exposure, exposed provider keys, unbounded spend, lost money)
- **<Title>** (`file:line` or component). What goes wrong: <a concrete scenario>. Fix: <the change>.
### High (duplicates, double charges, outages under load, quota exhaustion, timeouts on normal inputs, silent failures)
### Medium
### Low

## Over-engineering
Parts the product doesn't need yet: the assumption each rests on and why the numbers
don't support it, the cost it adds now, what to do instead, and the observable trigger
for adopting it later. Leave this section out if there are none.

## What's already good
Short bullets, so the user knows what to keep.

## Suggested shape
Optional: a short sketch (pseudocode or a diagram) of the corrected design when the fixes interact.
```

Describe each finding as a concrete failure scenario ("a visitor scripts 500 requests a minute through the public widget, and your provider quota runs out for every workspace"). That's what convinces someone to fix it.

## D: Decision

```markdown
**Recommendation:** <one sentence>

**Why, for your situation:**
- <reason tied to their context>
- <reason>
- <reason>

**The trade-off you're accepting:** <one or two sentences>

**Revisit when:** <the observable signal that should reopen the decision>
```

Keep a decision to roughly a screen. If answering properly needs a full design, say so and offer one.

## F: Challenge

Use it when the user wants a design stress-tested: what can go, and which assumption each component rests on. The design may be theirs, or one you proposed earlier in the conversation. The method is in `challenging-a-design.md`.

```markdown
# Challenge: <what was challenged>

## Verdict
One or two sentences: what the design can drop or shrink, what it must keep, and the
one or two assumptions everything hinges on.

## Defects found on the way
Problems that aren't about leaving things out (a data leak, a missing idempotency key, a
timeout longer than the platform allows), ranked by severity. Leave this section out if
there are none.

## The numbers it has to meet
Latency targets per type of path (time to first token, total time, job completion
time) at a percentile. The traffic pattern as numbers: requests or jobs a second at
peak, bursts, tokens per call, corpus size and growth, tenants. The latency budget for
each main path, step by step, showing how much of it the model takes.
Mark guesses as assumptions.

## Component by component
| Component | Job it does | Assumption it rests on (a number, or an observable condition) | Do the numbers support it? | Verdict | Flip point |
Verdict: keep, cut, defer, or replace with something smaller.
Flip point: the measurement that would reverse the verdict.
Every component the design adds beyond the baseline gets a row, including the ones you
keep, and so does any baseline part the user asks about.

## What it can leave out
For each component cut or deferred: what replaces it, what that saves (operations,
failure modes, cost, risk), and the trigger to bring it back.

## What it can't leave out
Components whose assumptions hold, the parts that protect money and data at any size,
and anything the numbers demand that the design lacks.

## Measure these first
The two or three numbers the verdicts depend on most, and how to measure each:
a log query, a load test, a provider dashboard.
```

Show the arithmetic behind every verdict, so the user can rerun it with their real numbers. When a verdict rests on a guessed number, say so. Challenge in both directions: a challenge that only removes things is as one-sided as a design that only adds them.
