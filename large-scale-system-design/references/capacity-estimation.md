# Capacity estimation

Estimates exist to find the order of magnitude and the dominant resource, not a precise answer. Round hard, state every assumption, show the formula, and say what decision each number drives. A number that doesn't change a decision isn't worth computing.

## Numbers to keep handy

| Quantity | Value | Shortcut |
|---|---|---|
| Seconds in a day | 86,400 | About 100,000 (overestimates by roughly 15%) |
| Seconds in a month | About 2.6 million | |
| Seconds in a year | About 31.5 million | |
| 1 million events a day | About 12 a second on average | |
| 1 billion events a day | About 12,000 a second on average | |
| Peak versus average | 2 to 3 times for most consumer apps | 10 times or more for launches, live events and push notifications |
| Bits and bytes | 8 bits per byte | 8 Mbps is 1 MB/s |
| 99.9% availability | About 43 minutes of downtime per 30-day month | |
| 99.99% availability | About 4.3 minutes per 30-day month | |

## Latency orders of magnitude

Approximate and hardware-dependent. Use them for ratios, not promises.

| Operation | Rough time |
|---|---|
| Main memory read | About 100 nanoseconds |
| SSD random read | Tens to a few hundred microseconds |
| Round trip inside one data center | About 0.5 milliseconds |
| Cache lookup over the network (Redis, Memcached) | About 0.5 to 1 millisecond |
| Simple indexed database query | About 1 to 5 milliseconds |
| Round trip across a continent | Tens of milliseconds |
| Round trip between continents | About 100 to 200 milliseconds |

What follows from these: a request that makes 50 sequential calls across regions is slow whatever else you do. Keep chatty calls inside one data center, batch them, and put content close to users.

## Rough capacity per unit

Starting points for sizing only. They vary by an order of magnitude with hardware and workload, so load-test before relying on them.

| Component | Order of magnitude |
|---|---|
| App server instance, simple JSON API | Hundreds to a few thousand requests a second |
| Relational primary, well-indexed simple queries | Thousands to tens of thousands of queries a second; fewer writes |
| Redis node | Around 100,000 simple operations a second |
| Kafka partition | Around 10 MB/s of writes, as a planning figure |
| WebSocket gateway node | Tens of thousands to hundreds of thousands of mostly idle connections, limited by memory |

## Formulas

- **Average requests per second** = daily active users × actions per user per day ÷ 86,400
- **Peak** = average × peak factor
- **Reads and writes separately.** Consumer content is usually read-heavy, from 10:1 to 100:1 or more
- **Concurrent users** (Little's law: concurrency = arrival rate × time spent). For viewing: daily users × minutes per user per day ÷ 1,440
- **Egress bandwidth** = concurrent viewers × average delivered bitrate
- **Daily egress in bytes** = total seconds watched per day × bitrate ÷ 8
- **Storage growth** = new items per day × (original + derived copies such as renditions and thumbnails) × any replication you pay for, then × 365 for a year
- **Cache size** = the hot working set, for example the 20% of items that take 80% of reads, × item size
- **Event volume** = daily users × events per user per day, and × event size for bytes
- **Machines** = peak load ÷ (capacity per machine × target utilization, often 50 to 60%), plus enough spare to lose one machine or one zone
- **Database CPU at peak** = peak queries a second × average CPU per query ÷ vCPUs. Take CPU per query from a load test: query latency and `pg_stat_statements` times include I/O and lock waits, so they overstate it. Waiting grows sharply above about 70% (`challenging-a-design.md`)
- **Database connections** = instances at peak × pool size per instance

## Worked example: short-video app at 10 million daily users

State the assumptions first:

| Input | Assumption |
|---|---|
| Daily active users | 10 million |
| Watch time | 30 minutes per user per day |
| Average delivered bitrate | 1.5 Mbps (mostly phones) |
| Peak factor | 2 |
| Uploads | 1% of users upload one video a day: 100,000 a day |
| Size per upload | A 30-second clip: about 30 MB original, about 20 MB for all renditions |
| Feed | Pages of 10 videos; about 30 seconds watched per video |
| Engagement events | About 100 per user per day (views, watch progress, likes, swipes) |

Then the results, each with the decision it drives:

| Quantity | Calculation | Result | Decision it drives |
|---|---|---|---|
| Average concurrent viewers | 10M × 30 ÷ 1,440 | About 210,000 | |
| Peak concurrent viewers | × 2 | About 420,000 | |
| Average egress | 210,000 × 1.5 Mbps | About 310 Gbps | Only a CDN can serve this, and it will be the largest cost |
| Peak egress | × 2 | About 630 Gbps | CDN capacity commitments; multi-CDN later |
| Daily egress | 310 Gbps × 86,400 s ÷ 8 | About 3.4 PB a day | Efficient codecs for popular videos pay back quickly |
| New storage | 100,000 × 50 MB | About 5 TB a day, about 1.8 PB a year | Object storage with tiering for old, unwatched videos |
| Upload writes | 100,000 ÷ 86,400 | 1 to 2 a second, with bursts | The metadata database is not the bottleneck |
| Feed requests | 10M × 6 pages ÷ 86,400 | About 700 a second, about 1,400 at peak | A stateless feed service over cached candidate pools |
| Engagement events | 10M × 100 ÷ 86,400 | About 12,000 a second, about 23,000 at peak; 1 billion a day | An event stream and aggregated counters, never one database update per view |

The conclusion to write down: the dominant resources are CDN egress, then event ingestion and the recommendation work behind the feed. The metadata database is small by comparison, so that's not where the design effort goes.

## Contrast: long-form subscription streaming

For a Netflix-like service, the shape changes:
- The catalog is curated: thousands of titles rather than a hundred thousand uploads a day. Each title is encoded into many renditions across several codecs, but total storage stays modest next to egress.
- Bitrates are higher because people watch on TVs. Around 5 Mbps for 1080p and 15 Mbps for 4K are typical recommended connection speeds. Sessions are long, so egress dwarfs everything else.
- Peaks are sharp: evenings in each time zone.
- Because the catalog is known in advance, popular titles can be pushed to edge caches ahead of demand, during off-peak hours. User-generated platforms can't do that for their long tail.

## Turning estimates into cost

At scale, the bill often breaks before the servers do, so finish every estimate with money:
- **Unit costs:** cost per daily user per month, and per 1,000 minutes watched (or per 1,000 requests). Unit costs stay meaningful as the product grows, where a monthly total doesn't.
- **Formula:** monthly delivery GB per daily user × price per GB, plus storage GB-months × price, plus compute. In the worked example above, 3.4 PB a day across 10 million users is about 10 GB of delivery per daily user per month.
- **Prices:** take them from the provider's current pricing page, and write the source and date next to them. Check the plan's limits as well as its headline price: flat-rate and tiered plans often cap requests or bandwidth, and your traffic must fit inside them. Show a range: list price, and a lower committed-use figure, because negotiated pricing at petabyte volumes is usually far below list. If you can't check current prices, still give a dollar range from labelled assumptions (for example $0.01 to $0.08 per GB) and say to confirm them. A unit cost in gigabytes alone doesn't tell anyone whether the business works.
- **Compare with revenue per user.** If delivery alone costs more than a user brings in, the design has to change (lower bitrate caps, efficient codecs, better cache hit ratios, committed pricing) before growth makes it worse.

## Common mistakes

- Mixing bits and bytes, a factor of 8
- Stopping at bandwidth and storage without a unit cost, which hides whether the business works at scale
- Using averages without a peak factor
- Forgetting derived data: renditions, thumbnails, indexes, replicas, backups
- Ignoring skew: one viral item can take a large share of all reads for a single key
- Precision theatre: three significant figures on guessed inputs. Round to one or two
- Not saying which decision the number drives

## Presenting estimates

Show a table of assumptions, then a table of results with the calculation and the decision for each. In an interview, say each formula out loud, round, and move on within a few minutes. The interviewer is listening for the method and the conclusion ("egress dominates, so the CDN is the core of this design"), not the arithmetic.
