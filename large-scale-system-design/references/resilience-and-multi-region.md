# Resilience, operations and multiple regions

At scale, something is always broken: a disk, a node, a dependency, a deploy. The goal is not to prevent every failure but to keep the core journeys working while parts fail, and to recover quickly.

## Timeouts and deadlines

- Every network call gets a timeout, shorter than its caller's. A call without a timeout eventually holds a thread, a connection and a user forever.
- Propagate deadlines: pass the remaining time budget downstream, so work the caller has already given up on stops.
- Set timeouts from measured latency (somewhat above the p99), not round numbers chosen once.

## Retries

- Retry only operations that are safe to repeat: reads, or writes carrying an idempotency key.
- Use exponential backoff with jitter. Without jitter, every client retries at the same moment and the spike repeats.
- Cap the attempts, and use a **retry budget**: retries may add at most a small share (say 10%) of normal traffic. When a dependency is struggling, unlimited retries multiply its load and turn a slowdown into an outage (a retry storm).
- Retry at one layer only. Three layers each retrying three times means 27 attempts on the bottom dependency.

## Circuit breakers and bulkheads

- **Circuit breaker:** after a dependency fails repeatedly, stop calling it for a while and fail fast (or serve a fallback), then let a few probe requests through to test recovery.
- **Bulkheads:** separate connection pools, thread pools and queues per dependency, and for critical versus non-critical traffic, so one slow dependency can't exhaust the resources everything else needs.

## Load shedding and backpressure

When demand exceeds capacity, reject some work early and cheaply rather than slowing everything down:
- Return 429 or 503 with `Retry-After` at the edge, before the request consumes resources
- Prioritize: playback and checkout before recommendations and analytics events
- Bound every queue, and limit concurrency adaptively based on observed latency
- Stream consumers apply backpressure naturally by pulling at their own pace; make sure producers can buffer or drop low-value events

## Rate limiting

- Per user, per IP, per API key and per endpoint, with tighter limits on expensive actions (uploads, search, account creation)
- Token bucket or sliding window algorithms, enforced at the edge or gateway, with shared state in Redis for global limits
- Return clear errors with `Retry-After`, and exempt internal health checks
- Rate limits also defend against scraping, credential stuffing and abuse

## Graceful degradation

Decide in advance what each journey falls back to:

| When this fails | Serve instead |
|---|---|
| Recommendation ranking | A cached popular or trending feed |
| The cache | Stale data from a secondary cache, or a reduced page |
| The count service | The last known counts, or hide them |
| High-bitrate delivery | Cap the bitrate ladder temporarily |
| Comments or reactions | Read-only mode |
| A non-essential feature | Switch it off with a kill switch |

## Deploy safety

Most outages follow a change. Ship changes the way you'd defuse something:
- Canary releases to a small share of traffic, watched against SLOs, with automatic rollback
- Progressive rollout across zones and regions, never everywhere at once
- Feature flags separate deploying code from releasing behaviour
- Treat configuration changes like code changes: reviewed, staged and reversible
- Database migrations that are backward compatible (expand, migrate, contract)

## SLOs and error budgets

- Pick SLIs per user journey, measured where the user feels them: playback start success rate, start-up time p95, upload success rate, feed load time
- Set SLOs a little below what users would notice, and below 100%. The gap is the error budget
- Alert on how fast the error budget is burning, not on every blip
- When the budget is spent, slow releases and fix reliability; when there's budget left, ship faster

The Google SRE book (2016) is the standard reference for this approach.

**Availability arithmetic:** dependencies called in series multiply. Three services at 99.9% each give about 99.7% together. Redundant copies in parallel add availability; serial chains remove it.

## Observability

- **Metrics:** rate, errors and duration for every service; utilization, saturation and errors for every resource
- **Logs:** structured, with a request ID on every line
- **Traces:** distributed tracing (OpenTelemetry) across services, sampled
- **Real-user monitoring:** what clients actually experience, by region, network and device
- A dashboard per user journey, linked from its alerts

## Redundancy levels

| Level | Protects against | When |
|---|---|---|
| Multiple instances | A process or machine failing | Always |
| Multiple availability zones | A data center failing | Every production system from stage 1 |
| Backups copied to another region | Losing a region's data | From stage 0; test restores regularly |
| Multiple regions serving traffic | Losing a region; distant users' latency | Stage 3 and up, or when the SLO or the audience demands it |

**Test your restores.** A backup that has never been restored is a hope, not a backup. Netflix's 2008 database corruption is the cautionary tale behind its move to the cloud.

## Multiple regions

Define two targets per class of data first: **RPO** (how much data you can afford to lose) and **RTO** (how long recovery may take). They decide the pattern.

| Pattern | How it works | Costs and risks |
|---|---|---|
| One region plus a CDN | Media and static content are global through the CDN; everything else is in one region | Most products stay here for a long time |
| Active-passive (warm standby or pilot light) | Data replicates to a standby region; fail over when the primary is lost | Failover must be rehearsed; asynchronous replication loses the last few seconds of writes |
| Home region per user | Each user's data lives in one region; reads and writes go there | Needs a directory; cross-region interactions (a follow across regions) need care |
| Global reads, single-region writes | Read replicas in every region; writes go to the primary region | Writes are slow for distant users; read-your-writes needs routing |
| Active-active | Every region serves reads and writes | Concurrent writes conflict: single-owner partitioning, mergeable data types, or a globally consistent database (Spanner, CockroachDB). The most expensive option |

Netflix's write-ups describe running active-active across AWS regions and regularly evacuating a region to prove it works. That took years and a large team.

Practicalities:
- **Traffic steering:** GeoDNS, anycast, or a global load balancer, with health checks
- **Capacity:** each surviving region must absorb a failed region's traffic. With three regions, run each at no more than about two-thirds of capacity
- **Cost:** data transfer between regions is billed and adds up; replicate what's needed, not everything
- **Data residency** rules may decide where data lives. Flag them; they're outside this method

## Cells

A cell is a complete, independent copy of the stack serving a slice of users, routed by user ID. A bad deploy, a poison request or an overloaded dependency then affects one cell, not everyone. Cells suit stage 3 and above; AWS describes using cell-based architecture widely for blast-radius reduction.

## Chaos engineering

Netflix introduced Chaos Monkey around 2011 to terminate production instances at random, so engineers had to build services that survive it. Start smaller:
1. Write down the expected behaviour when a dependency fails
2. Inject that failure in staging, then in a small slice of production
3. Watch the SLIs, and fix what broke
4. Run game days: rehearse a zone or region failover with the people who'd be on call

The prerequisites are good observability and fast rollback. Without them, chaos testing is just an outage.

## Failure modes

| Scenario | What happens | Mitigation |
|---|---|---|
| A dependency becomes slow, not down | Threads and connections pile up waiting | Timeouts, circuit breaker, bulkheads |
| A brief blip triggers synchronized retries | A retry storm keeps the dependency down | Jittered backoff, retry budgets, a single retry layer |
| A zone fails | Lost capacity in that zone | Multiple zones with headroom to absorb the loss |
| A region fails | Full outage, or failover | Tested failover, or regional evacuation in active-active |
| A bad deploy | Errors everywhere | Canary, progressive rollout, automatic rollback |
| The cache cluster is lost | The database gets all the traffic | Load shedding, gradual warm-up, consistent hashing (`caching-at-scale.md`) |
| Failover promotes a lagging replica | Recent writes lost | Semi-synchronous replication for critical data; reconcile from the event log |
| A sudden 10x surge (a celebrity mention, a push notification) | Autoscaling lags behind | Pre-scale for known events; shed low-priority traffic; cache public responses at the edge |
