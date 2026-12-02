# Feeds, recommendations and search

## Two kinds of feed

- **Following feeds:** posts from accounts the user follows. Twitter's home timeline, YouTube's Subscriptions tab, Instagram's following feed
- **Recommendation feeds:** whatever the system predicts the user will engage with, from anyone. TikTok's For You page, YouTube's home page, Netflix's rows

Most products blend both. The engineering problems differ: following feeds are a fan-out problem, and recommendation feeds are a retrieval and ranking problem.

## Following feeds: fan-out

| Approach | How it works | Strengths | Weaknesses |
|---|---|---|---|
| Fan-out on write (push) | When someone posts, write the post ID into each follower's timeline | Reads are one key lookup | An account with 30 million followers means 30 million writes per post |
| Fan-out on read (pull) | When someone opens the feed, fetch recent posts from everyone they follow and merge | Cheap writes | Expensive reads, especially for users following thousands of accounts |
| Hybrid | Push for normal accounts; pull for very large accounts and merge their posts in at read time | Bounded cost on both sides | Two code paths |

The hybrid is the standard answer at scale; Twitter's public talks described it. Details:
- Store only post IDs in timelines, and fill in the content from a cache of posts
- Cap each timeline's length (keep the newest few hundred entries); older pages fall back to a pull query
- Fan out asynchronously through a queue or stream, never in the request that created the post
- Fan out only to recently active followers; rebuild a timeline when an inactive user returns
- Deletes and blocks must also reach timelines; filter at read time as a safety net

## Recommendation feeds: the multi-stage pipeline

Scoring every item for every request is impossible, so the work narrows in stages, each more expensive per item and handling fewer items:

```
Candidate generation (millions -> thousands)
  -> Filtering (remove seen, blocked, unsafe, unavailable in the region)
  -> Ranking (thousands -> hundreds, with a heavier model)
  -> Re-ranking (diversity, freshness, exploration, policy)
  -> Page served, and impressions logged
```

YouTube published this two-stage design (candidate generation, then ranking) in "Deep Neural Networks for YouTube Recommendations" (2016).

1. **Candidate generation** pulls from several sources in parallel: followed creators, items similar to recent watches (nearest neighbours in an embedding space, often from a two-tower model searched with an approximate index such as HNSW, FAISS or ScaNN), trending in the user's region and language, fresh uploads, and collaborative filtering ("people who watched this also watched").
2. **Filtering** removes what the user has already seen (a per-user seen-set, often a Bloom filter), blocked creators, policy-violating or region-restricted items.
3. **Ranking** scores each remaining candidate with a richer model and many features, predicting outcomes such as watch time, completion, like, share, follow and "not interested". A weighted combination of those predictions becomes the score.
4. **Re-ranking** applies rules: no long run of one creator, a mix of formats, slots for exploration of new content, freshness boosts, safety and business rules.
5. **Logging:** every impression is logged with a request ID and the features used, so later engagement can be joined back for training.

### Latency budget

A feed request typically has a few hundred milliseconds end to end. Split the budget explicitly (for example retrieval 50 ms, feature fetching 30 ms, ranking 80 ms, the rest for filtering and assembly) and enforce it with timeouts. Precompute candidates for a user's next session in the background. When a stage is slow or down, degrade: serve a cheaper ranking or a cached popular list rather than an error.

### Features and the feature store

- **Batch features**, computed daily from the warehouse: a creator's average completion rate, a user's long-term interests
- **Real-time features**, updated from the event stream within seconds: what the user watched in this session, a video's engagement over the last ten minutes
- A **feature store** serves both at low latency, and uses the same definitions for training and serving. A mismatch between the two (training-serving skew) silently degrades recommendations.

### Fast adaptation

Part of what makes a short-video feed feel responsive is how quickly it reacts to the current session. ByteDance's Monolith paper (2022) describes training continuously from streaming engagement and syncing updated parameters to the serving system frequently. Netflix described a layered approach in 2013: offline computation for heavy work, nearline updates as events arrive, and online computation at request time. Most products get far with offline training plus real-time features, before they need online training.

### The training loop

Impressions joined with engagement -> training data -> offline training -> offline evaluation -> online A/B test -> gradual rollout. Watch for feedback loops: a model that only shows what's already popular starves new content and new creators. Reserve exploration traffic, and measure long-term retention, not just clicks.

### Cold start

- **New users:** ask for interests at onboarding, start from regional and language trends, and learn fast from the first session's swipes and watch times
- **New content:** staged exposure. Show a new video to a small batch of likely-interested users; if engagement is good, widen the audience in steps

## Start simple

| Stage | Feed | Move up when |
|---|---|---|
| 0 to 1 | Following feed by pull query; a "popular" feed by a time-decayed score (engagement divided by a power of the item's age) | Pull queries get slow, or engagement plateaus |
| 1 to 2 | Fan-out on write with the hybrid for big accounts; heuristic ranking (weighted engagement, recency, affinity to the creator); a nightly collaborative-filtering job | The catalog is too large for heuristics, and there's enough engagement data to train on |
| 2 to 3 | Two-stage pipeline with embeddings and a learned ranker; batch features; A/B testing | Session-level responsiveness matters; real-time signals would clearly help |
| 3+ | Real-time features, frequent or online training, multiple objectives | |

Managed recommendation services exist (Amazon Personalize, Google's Recommendations AI) and can bridge a stage for a small team.

## Pagination

Use cursors, never offsets: a ranked feed changes between requests, so offsets produce duplicates and gaps. For ranked feeds, generate a batch of ranked IDs per session, store it server-side briefly, and page through it with a cursor. Record shown IDs in the seen-set.

## Search

- An inverted index (Elasticsearch or OpenSearch; Postgres full-text early on), fed from the source of truth through change data capture or the event stream, never by dual writes from the app
- Rank by text relevance blended with popularity, freshness and personalization
- Autocomplete from a prefix index of popular queries and titles, cached heavily
- Keep the search cluster separate from the feed path, so a heavy search load can't slow the feed

## Failure modes

| Scenario | What happens | Mitigation |
|---|---|---|
| The ranking service is down or slow | Empty or slow feeds | Timeout, then a cached popular feed or the candidate order unranked |
| An account with millions of followers posts | Fan-out storm | Hybrid fan-out; big accounts pulled at read time |
| The feature store is stale or unreachable | Bad rankings | Default feature values; alert on feature freshness |
| The same video appears twice | Annoyed users | A seen-set per user; deduplicate within a page and across pages |
| A harmful video spreads before review | Policy and legal exposure | Staged exposure for new content; a global block checked at serve time |
| A model update tanks engagement | Lost retention | A/B tests and gradual rollout with automatic rollback on guardrail metrics |
