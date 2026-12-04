# Caching at scale

First check that a shared cache is needed at all: work out the latency budget and the database's utilization at peak (`challenging-a-design.md`). For public responses that are the same for every user, a CDN TTL or a small in-process cache often does the job. Personalized and long-tail reads at scale are where a shared cache earns its place.

## Small scale versus large scale

In a small app, a cache should only make a working system faster. If the app survives only while the cache is warm, the first cache failure takes it down, so fix the queries first (`databases-and-pooling.md`).

At scale the picture changes. The database could never serve the full read traffic, so the cache carries load. That's acceptable, but only if the cache is treated as critical infrastructure: sized, replicated, monitored, and planned for cold starts, stampedes, hot keys and lost nodes. Meta's "Scaling Memcache at Facebook" paper (2013) describes many of the techniques below.

## The layers

Each layer cuts the load on the next one. Plan them from the outside in:

| Layer | What it holds | Notes |
|---|---|---|
| Client (app or browser) | Images, video segments, API responses with cache headers | Free capacity; set `Cache-Control` deliberately |
| CDN or edge | Static assets, media, public API responses | Cache public, non-personalized responses (video metadata, trending lists) for a few seconds: at high traffic, even 5 seconds removes most origin load |
| Application cache | Redis or Memcached cluster: objects, rendered fragments, counters, sessions | The main shared cache |
| In-process cache | A small per-instance cache with a very short TTL | Absorbs hot keys before they reach the shared cache |
| Database | Its own buffer pool | Works best when the working set fits in memory |

Cache the shared parts and assemble the personal parts. A feed page might combine cached video metadata (shared by millions) with a small per-user list of IDs.

## Patterns

| Pattern | How it works | Use when |
|---|---|---|
| Cache-aside | The app reads the cache; on a miss it reads the database and fills the cache | The default |
| Read-through | The cache library loads from the database itself | You want loading logic in one place |
| Write-through | Writes go to the cache and the database together | Reads must see recent writes immediately |
| Write-behind | Writes go to the cache, and are flushed to the database later | Counters and other data where a small loss is acceptable |
| Refresh-ahead | Popular keys are refreshed before they expire | Predictable hot keys (trending lists, home page modules) |

## Invalidation

- **Delete on write, don't update.** On a write, delete the key and let the next read refill it. Updating the cache from the writer races with concurrent readers.
- **TTL as a backstop.** Every key expires eventually, so a missed invalidation heals itself.
- **Versioned keys.** Put a version in the key (`video:123:v7`); a write bumps the version and old entries simply age out.
- **Invalidate from the change log.** At scale, consume the database's change stream (change data capture) and delete affected keys, so no code path can forget. Meta described doing this from the MySQL commit log.
- **Stale-while-revalidate.** Serve the stale value while one request refreshes it, where a few seconds of staleness is fine.

**The stale-set race:** reader A misses and reads the old value from the database; writer B updates the database and deletes the key; reader A then writes the old value into the cache, where it stays until the TTL. Fixes: short TTLs, versioned keys, or leases (the cache hands out a token on a miss, and rejects a fill whose token was invalidated by a delete in between).

## Stampedes (thundering herds)

A popular key expires and thousands of concurrent requests miss at once, all hitting the database for the same row.

- **Request coalescing:** only one request loads the key; the rest wait for its result (single-flight, or a lease or lock in the cache)
- **Stale-while-revalidate:** keep serving the old value while one request refreshes
- **Jittered TTLs:** add randomness so keys written together don't expire together
- **Early refresh:** refresh popular keys a little before they expire, with a probability that rises as expiry approaches
- **Pre-warming:** load known-hot keys before a launch, a push notification or a big event

## Hot keys

A viral video's metadata key can take hundreds of thousands of reads a second, all landing on one cache node, while the rest of the cluster idles.

- **In-process cache** with a TTL of a second or two in front of the shared cache
- **Key replication:** store N copies (`video:123#0` to `video:123#7`), read a random copy, write or delete all of them
- **CDN caching** of the public response, so most reads never reach your servers
- **Hot-key detection:** monitor per-key request rates, and switch on the measures above automatically for the top keys

The write side has the same problem: see "Counters at scale" in `data-partitioning-and-replication.md`.

## Cold caches and cache failure

If the cache carries most of the load, losing it sends all that traffic to the database, which then falls over.

- **Plan capacity for partial loss.** Spread keys with consistent hashing, so losing one node remaps only that node's share. Replicate the cache across availability zones.
- **Warm up gradually.** Bring a new or emptied cache in slowly, or fill it from a warm one first. Meta used a small "gutter" pool to take over a failed node's keys temporarily.
- **Protect the database on misses.** Cap concurrent database loads per key and overall, and shed load (return a degraded response) rather than letting misses pile up.
- **Never flush everything at once,** on deploy or otherwise.

## Sizing and eviction

- Size for the hot working set, not all the data. Measure the hit ratio; for shared, read-heavy content aim high, often above 90%.
- LRU eviction suits most workloads; LFU suits stable popularity. Watch evictions: a rising rate means the cache is too small.
- Watch memory overhead per key, and avoid huge values. Split them, or cache the parts.

## Multi-region caches

Keep a cache per region, close to users. Invalidate across regions through the replicated change stream, and accept a short window of staleness. Never let one region's cache depend on another region's database for every miss.

## What not to cache

- Data with no reuse (one user's one-off query)
- Values that must be exact at the moment of reading (balances, inventory at checkout). Read those from the source of truth
- Anything you can't invalidate correctly and can't tolerate being stale
