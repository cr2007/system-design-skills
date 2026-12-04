# Leaguecast: backend design (draft 2)

Leaguecast is the official app for a national football league: live match pages, line-ups,
stats, match chat and goal alerts. Five engineers. Everything runs in one AWS region (UK).

## Targets
- Match page (score, timeline, line-ups, stats): p95 under 150 ms at the server. A goal must
  show on the match page within 10 seconds of the data provider's event.
- Posting a chat message: p95 under 300 ms at the server. Clients poll a match's chat every
  5 seconds.
- Goal alerts reach followers' phones within 30 seconds of the goal.

## Traffic (last season's analytics)
- 1.2 million installs. About 250,000 daily users on match days, 40,000 on other days.
- Normal match-day peak: about 600 requests a second.
- When a goal is scored in a big match, we push an alert to up to 400,000 followers. About a
  quarter open the app within 90 seconds, giving about 5,000 requests a second for about
  3 minutes.
- During those spikes: 85% are GET /matches/{id} (the same 25 KB JSON for every user), 10% are
  GET /matches/{id}/chat?after={cursor}, and 5% are POST /matches/{id}/chat (about 250 a second).
- Load test in staging, same instance sizes as production: 400 match-page requests a second
  put Postgres at 20% CPU, with a p95 match-page time of 22 ms. A match page runs 5 queries.
  Each API task served about 300 requests a second before its CPU passed 70%.
- The data provider sends a few match events a minute per match by webhook.

## Components
1. **API:** Node.js on ECS Fargate, 4 tasks, autoscaling on CPU. A scale-out takes about
   3 minutes to bring new tasks into service.
2. **Postgres:** RDS, 4 vCPUs, one primary, no replica.
3. **Redis cluster:** ElastiCache, 3 shards with 2 replicas each. Used for:
   a. cache-aside of match pages, TTL 30 seconds, invalidated when a provider event arrives
   b. sessions
   c. each match's recent chat messages
4. **SQS queues with a worker service:**
   a. chat posts: the API enqueues the message; the worker inserts it into Postgres
   b. goal alerts: the worker reads the followers and sends through FCM and APNs in batches
   c. data-provider webhooks: the webhook handler enqueues each event; the worker applies it
5. **Kafka:** MSK, 3 brokers, for analytics events (app opens, screen views). One consumer
   writes them to S3 for Redshift.
6. **CloudFront:** images only. API responses are not cached at the CDN.
