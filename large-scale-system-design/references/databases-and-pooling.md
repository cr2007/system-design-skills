# Databases, connections and pooling

These issues affect persistent services too, but serverless functions make them urgent: many short-lived instances can each open connections, and a database accepts only a limited number.

## The failure

Traffic rises, so the platform starts more instances. Each instance opens connections, and the database reaches its connection limit. New requests are refused with errors such as "too many connections", "sorry, too many clients already" or "remaining connection slots are reserved". Pages that needed one small piece of data fail, and a poorly built page can crash entirely.

This is especially likely when serverless functions connect to an existing company database that was set up for a few long-running apps.

## Fix in this order

1. **Request shape.** Fetch everything a page needs in one request. A page-level endpoint (such as `/team/:id/details`) that gathers the data for the whole screen beats several per-entity calls that all hit the database at once.
2. **Query shape.** Remove N+1 queries. One query for the team and then one per athlete should become a join or a single `IN (...)` query. ORMs hide these, so look for queries inside loops.
3. **Indexes.** Faster queries hold connections for less time.
4. **Connection management.** Even a well-built app can run out of connections during a viral spike. That is what a pooler is for.

## Caching is not the fix

Caching should make a working system faster, not make a broken system work. If the app only survives while the cache is warm, the first cache failure or cold cache takes it down. Fix the steps above first, then cache for speed.

## Connection poolers

A pooler holds a fixed, safe number of real database connections and shares them among many client connections. "Client" here means your backend, not the browser. Think of the pooler as a waiting room: 100 app connections might share 10 database connections. Most app connections sit idle most of the time, so waits are usually short.

| Situation | Option |
|---|---|
| Self-managed Postgres | PgBouncer, often on its own small server (for example, an EC2 instance) |
| MySQL | ProxySQL or a similar database proxy |
| AWS RDS or Aurora used from Lambda | RDS Proxy (managed) |
| Starting fresh on a serverless platform | A serverless-friendly database provider the platform recommends. It wraps the database and pooling behind one connection endpoint |
| The company already runs a pooler | Use it |

When starting fresh, the serverless-friendly provider is usually the best default, unless there's a reason to host the database yourself.

### Adding a pooler to an existing database
Keep the existing database, and keep the apps that already connect to it directly. Add the pooler as a new path used only by the serverless services. Nothing else has to change.

### NoSQL
Hosted NoSQL databases (DynamoDB, for example) usually manage connections for you, so this is mostly a relational-database problem. Self-hosted NoSQL can still have connection limits.

## Implementation notes

- **Create the database client once per instance**, at module scope, so warm invocations reuse it. Creating a new client (and its pool) on every request is a common cause of exhausted connections.
- **Keep the per-instance pool small** on serverless, often one to a few connections. Many instances multiplied by a large pool each will exhaust the database.
- **Use the pooled connection string** for serverless code and the direct one for migrations and admin tasks, when the provider offers both.
- **Watch for transaction pooling mode**, the usual mode for serverless. It lends a connection only for the length of a transaction, so features that depend on session state (some prepared-statement setups, session-level `SET`, `LISTEN/NOTIFY`, advisory locks) may misbehave. Check the driver or ORM docs for compatibility.
- **Release connections on shutdown.** An instance that dies while holding a connection can occupy a slot until a timeout frees it: the infrastructure version of a memory leak. Set idle and server-side timeouts so stuck connections get reclaimed.
- **Check database timeouts for long jobs.** Imports and exports can hit statement or proxy timeouts even after the function's maximum duration has been raised.

## Diagnosing "too many connections"

Walk the path one layer at a time. Small misconfigurations at several layers add up, which makes the cause hard to see from any single layer.

| Layer | What to check |
|---|---|
| Database | Current vs maximum connections. In Postgres: `SHOW max_connections;` and `SELECT state, count(*) FROM pg_stat_activity GROUP BY state;`. Many idle connections suggest clients holding connections without using them |
| Pooler | Pool size, pool mode, waiting clients (PgBouncer admin console: `SHOW POOLS;`, `SHOW CLIENTS;`). Confirm the pooler is actually in the path |
| App | Is a client created per request? How big is each instance's pool? Are there N+1 queries or chatty endpoints? How many instances run at peak? |

Likely causes, roughly from most to least common:
1. Serverless instances connecting directly, with no pooler
2. A new client or pool created on every request
3. Chatty endpoints and N+1 queries multiplying the connections each page view needs
4. A pool sized wrongly for the demand
5. Connections leaked by crashed or hung instances
6. A misconfigured database (for example, a maximum connection count far below what the instance size supports)

## At scale

- **Do the connection maths.** Peak instances × pool size per instance must stay below what the database (or its pooler) can take. Autoscaling multiplies the left side without warning, so set a ceiling on instances or route through a pooler.
- **One pooler per database, per shard.** With replicas and shards, each primary and replica gets its own pool. Vitess and similar systems pool connections in front of every shard.
- **Separate pools for separate work.** Give background jobs, analytics queries and user-facing requests different pools or replicas, so a heavy report can't take the connections a page view needs.
- **Long queries belong elsewhere.** Analytics over large tables goes to a replica or an analytics store, not the primary.
- **When one database isn't enough,** the next moves (replicas, splitting by domain, purpose-built stores, sharding) are in `data-partitioning-and-replication.md`.
