# Real-time features and notifications

## Transports

| Transport | Direction | Use it for |
|---|---|---|
| Polling | Client asks repeatedly | Rare updates; the simplest option, and fine more often than people think |
| Long polling | Client asks; server holds the request until there's news | Fallback where other transports are blocked |
| Server-sent events (SSE) | Server to client | Live counters, notifications in the web app, streamed updates |
| WebSockets | Both ways | Chat, live comments, presence, collaborative features |
| WebRTC | Peer to peer, or through a media server | Real-time audio and video, sub-second live streams |
| Mobile push (APNs, FCM) | Server to device, even when the app is closed | Notifications; waking the app to sync |

## The connection gateway

Long-lived connections need persistent services, not serverless functions (`hosting.md`).

```
Clients <-> Gateway nodes (hold connections only; no business logic)
               |  register "user U is on node N" in a shared store (Redis)
               |  subscribe to channels on a pub/sub bus
Business services -> publish to the bus -> the gateway nodes holding those users deliver
```

- **Keep gateways thin.** They authenticate, hold connections, send heartbeats and forward messages. Business logic lives in stateless services.
- **Capacity** is mostly memory per connection: one node can hold tens to hundreds of thousands of mostly idle connections after tuning. Size from peak concurrent connections (`capacity-estimation.md`).
- **Reconnects:** clients reconnect with exponential backoff and jitter, then resume from the last sequence number they received, so nothing is missed.
- **Deploys:** draining a node disconnects all its clients at once. Roll nodes slowly and spread reconnects with jitter, or a deploy becomes a self-inflicted thundering herd.

Managed options (Ably, Pusher, PubNub, Firebase, AWS API Gateway WebSockets, Cloudflare Durable Objects) remove most of this work for small teams.

## Chat

- **Ordering per conversation.** Assign sequence numbers per conversation from a single owner (route all writes for a conversation to one partition or one actor). Global ordering is neither needed nor affordable.
- **Storage:** a wide-column store keyed by conversation ID plus a time bucket, sorted by message ID, so "latest 50 messages" is one partition read. Discord's write-ups on moving from Cassandra to ScyllaDB (2023) are a good case study of what goes wrong at trillions of messages: hot partitions from very busy channels.
- **Store, then acknowledge, then deliver.** The sender gets an acknowledgement only after the message is durably stored; delivery to recipients is asynchronous.
- **Deduplication:** the client generates a message ID, so resends after a timeout don't create duplicates.
- **Offline users:** deliver a push notification, then sync on reconnect from their last-seen sequence number.
- **Receipts and typing indicators** are lower-value and can be dropped under load. Messages can't.

## Live comments and reactions at scale

A live stream with a million viewers can't send every comment to every viewer.
- **Batch:** gather messages per room for a short tick (100 to 500 milliseconds) and send them as one frame
- **Sample:** above a threshold, show each viewer a representative subset, plus the comments of people they follow and of the creator
- **Aggregate reactions:** send "+1,203 hearts" per tick, never one event per tap
- **Fan out hierarchically:** a room's messages go to the gateway nodes that have viewers in that room, and each node delivers locally
- **Rate-limit and moderate** per user and per room before fan-out

## Presence

"Online now" is a heartbeat with a TTL: the key expires if heartbeats stop. Send presence changes only to people who can see them (open conversations, close friends), and show approximate states ("active recently") for large groups. Presence is the classic feature whose fan-out cost grows faster than the user count, so scope it tightly.

## Notifications

```
Domain event (a followed creator uploaded)
  -> Notification service: who should hear about it?
       -> per-user preferences, mutes, quiet hours, frequency caps, digests
       -> deduplication on an idempotency key (user, event)
  -> Channel routing: push, email, in-app
  -> Providers (APNs, FCM, an email service) with their rate limits
  -> Delivery and engagement events back, by webhook (see webhooks.md)
```

- **Fan-out for big creators:** a creator with 20 million subscribers uploads. Expand the audience in batches through a queue and spread delivery over minutes; deliver to recently active users first. A synchronous loop in the upload request will time out and retry, sending duplicates.
- **Idempotency** on (user, event, channel), because fan-out jobs retry.
- **Respect provider limits** and invalid tokens: remove device tokens the push provider reports as unregistered.
- **Too many notifications** loses users. Frequency caps and digests are product features, and the system must support them.

## Failure modes

| Scenario | What happens | Mitigation |
|---|---|---|
| A gateway deploy disconnects everyone | A reconnect storm that overloads authentication and the database | Slow rolling deploys, jittered reconnects, resume by sequence number, cached auth checks |
| A gateway node crashes | Its users lose messages in flight | Store before acknowledging; resume from the last sequence number |
| A message is sent twice after a timeout | Duplicate in the chat | Client-generated message IDs, deduplicated on write |
| One room is very hot | One node or partition overloads | Shard the room across nodes; batch and sample |
| Big-creator upload fan-out | Notification queue spike, provider throttling | Batched, prioritized fan-out; rate limits; retries with backoff |
| The push provider rejects tokens | Wasted sends, possible throttling | Prune invalid tokens from provider feedback |
