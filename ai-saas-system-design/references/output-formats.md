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
