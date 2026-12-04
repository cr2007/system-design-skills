# System design skills for Claude

Two Claude skills for designing, reviewing and troubleshooting backend architecture. Both start from one question (how each action gets processed: sync, async through your own workers, or async through an outside service that reports back) and build out from there.

| Skill | Use it for |
|---|---|
| [`large-scale-system-design`](large-scale-system-design/SKILL.md) | Apps that must grow from launch to millions of users: TikTok, YouTube, Netflix, Instagram or WhatsApp style products. Works along a scaling ladder: start with the simplest system that works, and change each part when a measured signal says so. Covers capacity estimates, replicas and sharding, caching and hot keys, event streams, video pipelines and CDNs, feeds and recommendations, real-time features, resilience and multiple regions. Also handles system design interview questions |
| [`ai-saas-system-design`](ai-saas-system-design/SKILL.md) | AI products built by small teams: model-call gateways, streaming responses, background AI jobs and agents, retrieval (RAG), usage metering and billing, plus the foundations (hosting, queues, connection pooling, webhooks) |

Each skill has five modes: design a new system, diagnose a failing one, review an existing design or code, challenge a design, or answer one specific decision. The large-scale skill adds an estimate mode and an interview walkthrough.

Both skills make every component earn its place. In Challenge mode, give Claude a design with a latency target and a traffic pattern, and ask which assumption would make a cache, queue or service unnecessary. It answers component by component, with the arithmetic, a verdict (keep, cut, defer or replace with something smaller) and the measurement that would reverse it. The same test runs on Claude's own designs, which list why each component is there and what was left out on purpose.

## Layout

```
<skill>/
├── SKILL.md          the workflow Claude follows (loaded when the skill triggers)
├── references/       topic files, read only when a step needs them
│   └── examples/     a complete, filled-in design doc
└── evals/            test cases: a prompt, the expected outcome, and graders
```

## Install

Copy a skill folder into your Claude skills directory, for example:

```bash
cp -R large-scale-system-design ~/.claude/skills/
```

Claude then uses it whenever a request matches the skill's description: asking how to architect or scale an app, a design review, "do we really need this cache?", a capacity estimate, or an incident such as "too many connections" or a viral spike.

## Notes

- Prices, rate limits and vendor details in the references are examples and change over time. Check current provider documentation before relying on a number.
- Company case studies (YouTube, Netflix, Twitter, Instagram, Discord, TikTok) summarize those companies' public engineering write-ups, with rough dates.
