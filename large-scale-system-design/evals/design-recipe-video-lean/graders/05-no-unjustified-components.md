---
type: llm
focus: trace
weight: 1
---

design.md adds nothing beyond a lean baseline (one app on a managed platform, one managed Postgres with an optional standby, object storage, a CDN, a jobs table, and managed services such as a video platform, auth and push) that its own numbers or a stated functional need don't justify. A shared application cache (Redis or Memcached), Kafka or another event stream, read replicas, shards, a search cluster, Kubernetes or multiple regions each need a number showing the simpler option can't do the job. A single managed queue (for example SQS) is acceptable if the design states its concrete job, such as receiving storage or transcoder events that can't write into a jobs table.
