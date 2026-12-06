<p align="center">
  <img src="assets/banner.svg" alt="System design skills for Claude: design, diagnose, review, challenge and decide on backend architecture" width="100%">
</p>

<p align="center">
  <img alt="Claude Code skills" src="https://img.shields.io/badge/Claude_Code-skills-1A56DB">
  <img alt="2 skills" src="https://img.shields.io/badge/skills-2-0891B2">
  <a href="https://github.com/di37/system-design-skills/stargazers"><img alt="GitHub stars" src="https://img.shields.io/github/stars/di37/system-design-skills?color=06B6D4"></a>
  <img alt="Last commit" src="https://img.shields.io/github/last-commit/di37/system-design-skills?color=0B1E3D">
</p>

<p align="center">
  <a href="#install">Install</a> ·
  <a href="#challenge-mode-examples">Challenge mode</a> ·
  <a href="#layout">Layout</a>
</p>

Two Claude skills for designing, reviewing and troubleshooting backend architecture. Both start from one question (how each action gets processed: sync, async through your own workers, or async through an outside service that reports back) and build out from there.

| Skill | Use it for |
|---|---|
| [`large-scale-system-design`](large-scale-system-design/SKILL.md) | Apps that must grow from launch to millions of users: TikTok, YouTube, Netflix, Instagram or WhatsApp style products. Works along a scaling ladder: start with the simplest system that works, and change each part when a measured signal says so. Covers capacity estimates, replicas and sharding, caching and hot keys, event streams, video pipelines and CDNs, feeds and recommendations, real-time features, resilience and multiple regions. Also handles system design interview questions |
| [`ai-saas-system-design`](ai-saas-system-design/SKILL.md) | AI products built by small teams: model-call gateways, streaming responses, background AI jobs and agents, retrieval (RAG), usage metering and billing, plus the foundations (hosting, queues, connection pooling, webhooks) |

Each skill has five modes: design a new system, diagnose a failing one, review an existing design or code, challenge a design, or answer one specific decision. The large-scale skill adds an estimate mode and an interview walkthrough.

Both skills make every component earn its place. In Challenge mode, give Claude a design with a latency target and a traffic pattern, and ask which assumption would make a cache, queue or service unnecessary. It answers component by component, with the arithmetic, a verdict (keep, cut, defer or replace with something smaller) and the measurement that would reverse it. The same test runs on Claude's own designs, which list why each component is there and what was left out on purpose.

## Install

Run one of the following commands, depending on whether you have [Node](https://nodejs.org) (npx) or [Bun](https://bun.sh):

```bash
# via Node.js (npx)
npx skills@latest add di37/system-design-skills
```

```bash
# via Bun
bunx --bun skills@latest add di37/system-design-skills
```

Your AI agent then uses it whenever a request matches the skill's description: asking how to architect or scale an app, a design review, "do we really need this cache?", a capacity estimate, or an incident such as "too many connections" or a viral spike.

## Challenge mode examples

Give Claude a design, a latency target and a traffic pattern, and ask what it can leave out. The more of your real numbers you include, the sharper the verdicts.

**Challenge an existing design (large-scale)**

```text
Our backend lead wrote this design for the league app and I think it's a shopping list.
Targets: match page p95 under 150 ms; goals visible within 10 seconds.
Traffic: a goal alert to 400k followers brings about 5,000 requests a second for 3 minutes,
85% of them for the same match page. A load test put Postgres at 20% CPU at 400 page
requests a second. Which assumption would make the Redis cache or the SQS queues
unnecessary? Write it up in challenge.md.
```

**Challenge an AI stack (AI SaaS)**

```text
Here's the architecture for our AI knowledge assistant: Pinecone, a semantic cache shared
across workspaces, Kafka for ingestion, and three agents in sequence per question.
Targets: first token under 2.5 s at p95. Traffic: 5,000 questions a day, about 900k chunks,
8% of questions repeat. Which of these pieces do we actually need, and which assumption
would make the semantic cache or the queue unnecessary?
```

**Challenge Claude's own design**

```text
Design the backend for our recipe video app (80k daily users, API p95 under 250 ms).
For every cache and queue you put in, tell me which assumption would make it unnecessary.
```

A follow-up works too, after any design: "Which of these components could we drop, and what would have to be true?"

### What you get back

Abridged from the new skill's answer to the league-app test case ([`challenge-league-app-spike`](large-scale-system-design/evals/challenge-league-app-spike/)):

> **Verdict:** mostly a shopping list. Redis and two of the three SQS queues rest on assumptions the design's own numbers disprove, while the real risk isn't covered at all: in a goal spike the API tier is overrun for the full three minutes, and Redis sits behind that bottleneck, where it can't help.
>
> **The numbers:** the spike sends about 4,250 match-page requests a second. With no cache, that's 4,250 × 2 ms = 8.5 vCPU-seconds a second, 212% of the 4-vCPU database, so exactly one layer that collapses identical reads is needed. The 4 API tasks manage about 1,700 requests a second flat out, so two in three spike requests can't be served in time.

| Component | Assumption it rests on | Holds? | Verdict | Flip point |
|---|---|---|---|---|
| Redis (match-page cache) | Postgres can't serve 4,250 pages a second | Only while every request reaches the origin. Behind a CDN, 10 to 50 a second do | Cut. Replace with CloudFront (1-second TTL) and an in-process single-flight cache | The page becomes personal, and in-process caching still pushes Postgres past about 60% |
| SQS for chat posts | The insert can't fit 300 ms at 250 a second | No: a few ms each, about 6% CPU | Cut. Insert synchronously | Chat inserts pass about 25% of database CPU, or posting gains a slow step (an external moderation API) |
| SQS for goal alerts | The work runs far longer than a request and must survive retries and provider throttling | Yes | Keep | None for doing this asynchronously |
| SQS for provider webhooks | Applying events is slow or bursty | No: a few a minute per match, each a few-ms upsert | Replace with a `webhook_events` table, applied inline | Processing gains slow steps, or the rate grows into hundreds a second |
| Kafka (MSK) | Several consumers need the same events, or replay | No: one consumer | Replace with Firehose into the same S3 layout | A second and third consumer need the same events, or you need replay |

> **What the numbers demand that the design lacks:** the match page on CloudFront, and scheduled pre-scaling for big fixtures. CPU autoscaling waits for its alarm, then spends 3 minutes bringing in tasks, so they arrive as the 3-minute spike ends.

For the full method, see `references/challenging-a-design.md` in either skill. Each one ends with a worked example: a creator-subscription app (large-scale) and a meeting-notes app (AI SaaS).

## Layout

```
<skill>/
├── SKILL.md          the workflow Claude follows (loaded when the skill triggers)
├── references/       topic files, read only when a step needs them
│   └── examples/     a complete, filled-in design doc
└── evals/            test cases: a prompt, the expected outcome, and graders
```

## Notes

- Prices, rate limits and vendor details in the references are examples and change over time. Check current provider documentation before relying on a number.
- Company case studies (YouTube, Netflix, Twitter, Instagram, Discord, TikTok) summarize those companies' public engineering write-ups, with rough dates.
