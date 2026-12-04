# Output formats

Use the template that matches the mode. Drop a section when it truly doesn't apply (a product without video has no media section), and say so in one line, so the reader knows it wasn't forgotten.

Write for the people who will build and run the system. Every recommendation carries its reason, tied to their numbers and stage ("because egress is about 3 PB a day, the CDN is the core of this design"), not a generic best practice. Mark estimates as estimates, and label prices and vendor limits with a date or leave them out: they change.

## A: Design doc

```markdown
# <System name>: architecture

## Summary
Three to five sentences: what it does, the stage it's designed for, the dominant resource,
and the key decisions.

## Requirements and assumptions
Functional: the core actions.
Non-functional, with numbers: daily users now and target, peak factor, latency targets,
availability SLO, consistency needs per feature, regions.
Mark guesses as assumptions.

## Capacity estimates
| Input | Assumption |
| Quantity | Calculation | Result | Decision it drives |
Name the dominant resource.

## Stage on the scaling ladder
Where the product is now, what this design targets, and the seams built for later stages.

## Actions and how they're processed
| Action or event | Mode | Why |
(sync / async-internal / async-external)

## APIs
The key endpoints or messages: method, path, purpose, idempotency, pagination.

## Data model and storage
Entities, access patterns, the store for each, partition keys, ID scheme,
consistency per feature, what is derived and how it's rebuilt.

## Services and hosting
| Service | Responsibility | Hosting type | Example platform | Why |

## Data flow
A Mermaid flowchart: clients, CDN, gateway, services, stores, caches, queues and streams,
external providers. Show the read path and the write path.

## Read path
Cache layers, CDN, invalidation, hot-key handling.

## Write path and asynchronous work
Jobs, queues, streams, outbox or change data capture, idempotency, retries.

## Domain deep dives
Only those that apply: media pipeline, feed and recommendations, real-time and
notifications, search, payments and webhooks.

## Hot spots and skew
Viral items, large accounts, peak hours: what happens and how it's absorbed.

## Resilience and operations
SLOs, timeouts and retries, rate limits, degradation plan, deploy safety,
zones and regions, observability.

## Failure modes
| Scenario | What happens | Mitigation |
Core cases (dies halfway, runs twice, out of order, exceeds a timeout, user leaves after
paying) and scale cases (viral key, large-account fan-out, cold cache, replica lag,
zone or region loss, consumer lag, retry storm, bad deploy, 10x surge).

## Cost drivers
The few line items that dominate, the levers for each, and a unit cost
(per daily user per month, or per 1,000 minutes watched) from list prices
labelled with their source and date. Compare it with expected revenue per user.

## Why each component is here
| Component | Job it does | Assumption it rests on (a number, or an observable condition) | Flip point (what would make it unnecessary) |
Every component beyond the baseline gets a row: the result of the necessity test
(`challenging-a-design.md`).

## Left out on purpose
| Component | Why it isn't needed now (the assumption: a number where the job is load, latency or cost) | Trigger to add it |
Components a reader would expect in a design like this and won't find: a shared cache,
a message broker, an event stream, replicas, shards, extra services, extra regions.
Don't repeat rows from the scaling roadmap.

## Scaling roadmap
| Component | Now | Upgrade trigger | Next |

## Open questions
What you need from the user to firm up the design.
```

For an Estimate request, the Requirements, Capacity estimates and Cost drivers sections on their own make a complete answer, with a closing line on what the numbers mean for the design.

## B: Diagnosis

```markdown
# Diagnosis: <symptom in a few words>

## What's happening
Two to four sentences tracing the mechanism, from the trigger to the symptom.

## Likely causes, ranked
1. **<Cause>**: why it fits the evidence. **Confirm by:** <a specific metric, log query or command>.
2. ...

## Fixes, in order

### Today: stop the bleeding
Changes that take effect within hours with no code release and no app release:
configuration, feature flags and kill switches, autoscaling and pool limits, timeouts,
CDN or edge cache rules, rate limits.

### This week
Small server-side code changes that remove the trigger.

### Structural
The changes that keep it from happening at the next 10x, each with its trigger or deadline.

For every fix: what to change, why, and what it needs to ship
(config, server deploy, schema migration, or a client app release).

## If it happens again before the fixes land
A short runbook: the signal to watch, and the switches to flip, in order.

## Preventing it next time
Monitoring, alerts, limits, load tests with realistic skew, game days.
```

Walk the path layer by layer: client, CDN, load balancer, service, cache, database or stream. Incidents at scale usually combine layers: a hot key that overloads one cache node, misses that stampede the database, and retries that keep it down.

Order fixes by how fast they take effect, not by how important they are. A fix that needs a mobile app release takes days or weeks to reach most users, so it can never be the first line of defence, however right it is. Keep every "Confirm by" check concrete (a query, a command, a metric name), because the team will run them while reading.

## C: Review

```markdown
# Review: <what was reviewed>

## Verdict
One or two sentences: will it work at the stated scale, and what must change first.

## Findings
### Critical (data loss, security hole, outage at expected load, unbounded cost)
- **<Title>** (component or `file:line`). What goes wrong: <a concrete scenario with numbers>. Fix: <the change>.
### High (falls over at the next 10x, hot spots, retry storms, missing idempotency, no degradation path)
### Medium
### Low

## Over-engineering
Parts built for a stage the product hasn't reached: the assumption each rests on and why
the numbers don't support it yet, the cost it adds now, what to do instead, and the
observable trigger (a metric, threshold or symptom) for adopting it later. Every deferred
item gets its own trigger, sharding included. Leave this section out if there are none.

## What's already good
Short bullets, so the user knows what to keep.

## Suggested shape
Optional: a short sketch or diagram of the corrected design when the fixes interact.
```

Describe each finding as a concrete failure scenario ("a creator with 2 million followers posts, and the request loops over 2 million inserts, times out, and the client retries, so the post is fanned out twice"). Reviews at scale should catch both under-engineering and over-engineering.

## D: Decision

```markdown
**Recommendation:** <one sentence>

**Why, for your situation:**
- <reason tied to their numbers and stage>
- <reason>
- <reason>

**The trade-off you're accepting:** <one or two sentences>

**Revisit when:** <the observable signal that should reopen the decision>
```

Keep a decision to roughly a screen. If answering properly needs a full design, say so and offer one.

## E: Interview walkthrough

Follow the order interviewers expect, and keep each part proportionate to a 45-to-60-minute conversation:

```markdown
# Design <product>

## 1. Requirements (about 5 minutes)
Functional: the three to five core features in scope, and what's explicitly out.
Non-functional: scale, latency, availability, consistency per feature.

## 2. Estimates (about 5 minutes)
The few numbers that matter, with formulas; name the dominant resource.

## 3. API
The key endpoints.

## 4. Data model
Entities, stores, partition keys.

## 5. High-level design
A diagram and a walk through the main read and write paths.

## 6. Deep dives (most of the time)
Two or three of the hardest parts, for example video delivery, feed generation,
counters under viral load. Compare options and choose.

## 7. Bottlenecks and failure modes
What breaks first, and how it's handled.

## 8. Evolution
What changes at 10x, what you left out on purpose and the assumption behind each omission,
and what you would build first if starting tomorrow.
```

What interviewers listen for: clarifying questions before designing, numbers that drive choices, trade-offs stated out loud ("fan-out on write makes reads cheap but celebrity posts expensive, so..."), and awareness of failure. Name the trade-off every time you choose.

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
The latency target at a percentile, and where it's measured. The traffic pattern as
numbers: peak requests a second per main path, reads versus writes, the size and
length of bursts, key skew. The latency budget for each main path, step by step.
Mark guesses as assumptions.

## Component by component
| Component | Job it does | Assumption it rests on (a number, or an observable condition) | Do the numbers support it? | Verdict | Flip point |
Verdict: keep, cut, defer, or replace with something smaller.
Flip point: the measurement that would reverse the verdict.
Every component the design adds beyond the baseline gets a row, including the ones you
keep, and so does any baseline part the user asks about.

## What it can leave out
For each component cut or deferred: what replaces it, what that saves (operations,
failure modes, cost), and the trigger to bring it back.

## What it can't leave out
Components whose assumptions hold, and anything the numbers demand that the design
lacks.

## Measure these first
The two or three numbers the verdicts depend on most, and how to measure each:
a query, a load test, a metric.
```

Show the arithmetic behind every verdict, so the user can rerun it with their real numbers. Say which load each verdict is tested against: today's peak, or the next stage's. When a verdict rests on a guessed number, say so: "if the page is identical for every user (please confirm), the CDN can serve it". Challenge in both directions: a challenge that only removes things is as one-sided as a design that only adds them.
