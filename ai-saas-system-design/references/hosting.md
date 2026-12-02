# Where services run

## Decide per service

Services in one product often run in different environments. An API might run as serverless functions, its video workers as a persistent service, and its webhook ingest as an edge function. A system diagram should show each service separately, with the environment it runs in. Assuming everything runs on one platform is a common mistake.

"Where" here means the type of environment. These related concerns are separate decisions:
- **Deployment process** (pipelines, CI/CD): how code gets there
- **Location** (a country for data law, private networks, on-prem): where it physically or logically sits
- **Packaging** (containers, Docker): a layer that works with any environment, not a category of its own

Cloud vs on-prem vs hybrid is a separate decision too. On-prem usually means dedicated servers rather than functions.

## The grid

| | Serverless: hardware hidden, pay per use | Serverful: you choose the specs and manage the box |
|---|---|---|
| **Functions** (start on demand, short-lived) | Serverless functions: AWS Lambda, Vercel functions, Netlify functions, Cloudflare Workers | Rare: self-hosted function platforms such as OpenFaaS or Knative. Ignore unless the user already runs one |
| **Persistent service** (always running) | Managed services: Railway, Fly.io, Render, Heroku | Your own servers: a VPS, AWS EC2, bare metal |

"Serverless" doesn't mean there is no server. The server is hidden from you, and you pay for usage. "Serverful" (or provisioned) means you pick the RAM, CPU and storage and you're responsible for the machine, even when it's a virtual machine in the cloud.

The managed-services cell is a spectrum: some let you choose instance sizes. What matters is whether you manage the operating system and the machine.

## Serverless functions

### Deployment styles
- **A small snippet**, such as a waitlist signup handler. Very cheap.
- **The whole app behind one entry point.** This is the usual choice for a backend: package the API as one unit rather than dozens of separate functions.

### Cold starts and scale to zero
When an app is idle, the platform may run zero instances (scale to zero). The next request then waits while an instance starts, which is a cold start. Depending on the platform and the size of the app, that can take several seconds. Small snippets on some platforms start almost instantly.

It matters because a slow first response can make the app look broken. Someone submits a form, sees nothing happen, and leaves.

The same behavior is also the main benefit: you only pay when the app is used.

Options:
- A platform setting that keeps instances warm (minimum instances, or provisioned concurrency on Lambda). Often paid
- Enough real traffic that the app rarely goes cold
- A scheduled ping to keep it warm. This is a hack; prefer the platform setting
- A business check: if the app goes cold because nobody uses it, more users may matter more than warm instances. But a niche tool for a small audience can be low-traffic and still successful, so don't assume

### Timeouts
Functions have a maximum run time, even when warm (for example, 15 minutes on AWS Lambda; Vercel's limit depends on plan and configuration). Long tasks fail with a timeout.

Options, roughly in order:
1. Check the platform's maximum-duration setting and raise it if needed
2. Make the task faster (a missing database index is a common culprit)
3. Split the task into smaller pieces
4. Hand long work to a persistent service built for it

Database-side timeouts can cause the same failure (statement timeouts, proxy idle timeouts). When long imports or exports fail, check both.

### Statelessness
Every invocation is independent. Two requests may run on different machines, so a variable set for one visitor won't exist for the next. Warm instances sometimes keep module-level state between invocations, but treat that as an optimization, never as something to rely on.

Consequences:
- No in-memory cache you can depend on. Use a separate cache service
- No durable local disk. Use object storage or a database
- No long-lived connections, so WebSockets and real-time features fit badly. Put them on a persistent service or a managed real-time provider

### Benefits and costs
- Scaling, load balancing and machine failures are handled for you
- In exchange, your code has to handle timeouts, statelessness and connection management
- Very cheap at small scale (free tiers or a low monthly bill). At large, steady load it tends to cost more than provisioned capacity

### Local vs production
A laptop has no cold starts and no function timeouts, so code that works locally can fail once deployed. Long imports and exports are the classic example: they may need the function duration raised and database timeouts adjusted as well. Deploy early, and test the long and spiky paths in the real environment.

## Persistent services

Choose a managed service or your own server when a service needs to:
- Run longer than the function timeout (video encoding, large imports)
- Hold long-lived connections (WebSockets, real-time)
- Keep local disk state that is expensive to rebuild
- Run several processes side by side (an app plus a cache)

Managed services keep machine management off your plate, at a higher price. Your own servers give full control and often lower cost at steady load, but you handle patching, monitoring and recovery.

### Same-box cache vs a separate cache
On a server you provision, you can run a cache (Redis, for example) next to the app. That's a reasonable small-scale setup because cache contents aren't critical: if the box restarts, the cache is lost and fills up again.

Functions can't do this. The next step up is a separate cache service that many app instances, including functions, can share.

### Disk state
The same reasoning applies to disk. If a service depends on large local state that can be rebuilt (a blockchain node re-syncing from its last checkpoint, for example), a provisioned box with a real disk is simpler than forcing the service into functions plus external storage.

## AI workloads

### When you call hosted model APIs (the common case)
Your backend runs no GPUs. It mostly waits on the provider, so it's I/O-bound rather than CPU-bound. That has three consequences:
- **Duration limits bite first.** A single generation can take tens of seconds, a reasoning model can think for minutes, and agents chain many calls. Check every path that calls a model against the platform's maximum function duration, including retries.
- **Billing shape matters.** Platforms that bill wall-clock time charge you for every second spent waiting on tokens; platforms that bill active CPU time charge little for it. With many concurrent streams, that difference can dominate the hosting bill.
- **Concurrency is set by the provider, not by your servers.** Adding instances doesn't help once you hit the provider's rate limit (`llm-gateway.md`).

### When you run models yourself
Self-host when you need an open or fine-tuned model, data must not leave your infrastructure, steady high volume makes per-token pricing more expensive than GPUs, or latency needs it. Otherwise, hosted APIs are the default: no GPUs to manage, and access to the strongest models.

| | Serverless GPU | Dedicated GPU |
|---|---|---|
| Examples | Modal, Replicate, RunPod Serverless, Baseten | Cloud GPU instances, GPU-focused providers, your own hardware |
| Good for | Spiky or low traffic, batch jobs, experiments | Steady traffic, the lowest cost per token at high utilization |
| Cold starts | Severe: loading model weights can take tens of seconds or more | None while running |
| You manage | The model and its serving code | Also drivers, scaling, failover and utilization |

Scale to zero is a sharper trade-off with GPUs. Idle GPUs are expensive, but cold starts are measured in tens of seconds, not hundreds of milliseconds. Keep a warm minimum for interactive paths, and let batch paths scale to zero. Put a queue in front of self-hosted inference, so a burst waits instead of failing.

### Other AI-shaped services
- **Real-time voice and WebSockets** need persistent services (`streaming.md`).
- **Long agent runs and pipelines** go to a persistent worker, a durable execution engine, or a hosted agent runtime (`ai-jobs-and-agents.md`).
- **Document processing** (PDF parsing, OCR) can be CPU- and memory-heavy. A persistent worker or a container-based job often suits it better than a small function.

## Quick decision guide

| Signal | Lean toward |
|---|---|
| Spiky or low traffic, short requests, small team | Serverless functions |
| Needs WebSockets or real-time | A managed persistent service, or a managed real-time provider |
| Jobs longer than the function timeout | A persistent worker (managed or your own server) |
| Large local disk state | Your own server, or a managed service with volumes |
| Steady high load, cost-sensitive, ops skills available | Your own servers |
| Always on, but no appetite for managing machines | A managed persistent service |
| Infrastructure already in place | Fit the new service around it; add pieces rather than migrate |
| Calls hosted model APIs, mostly streaming chat | Serverless functions with a raised duration limit, preferably billed by CPU time |
| Generations or agent runs that may outlast the function limit | A background worker, durable engine or hosted agent runtime, with progress streamed to the UI |
| Open or fine-tuned models, spiky traffic | Serverless GPU, with a warm minimum for interactive paths |
| Open models with steady high volume | Dedicated GPUs with a queue in front |
