# Snapgram backend design (v1)

Team: 4 engineers. Launch target: 50k daily users in the first 6 months.

## Services

We'll launch with 12 microservices (users, auth, posts, media, feed, likes, comments, follows, notifications, search, analytics, admin), each with its own Postgres database, on a self-managed Kubernetes cluster. Services talk over REST and a self-hosted Kafka cluster (3 brokers).

## Posting a photo

1. The app sends the photo as base64 inside the JSON body of `POST /posts`.
2. The posts service decodes it and stores the image bytes in a `bytea` column of the `posts` table.
3. In the same request, the posts service calls the feed service, which loops over the author's followers and inserts one row per follower into `timeline(user_id, post_id, created_at)`.
4. Still in the same request, the notifications service sends a push notification to every follower. Then the request returns 201.

Several creators we're partnering with have 2-5M followers on other platforms and will bring their audiences.

## Feed

`GET /feed?page=N` runs:

```sql
SELECT post_id FROM timeline
WHERE user_id = $1
ORDER BY created_at DESC
LIMIT 20 OFFSET N * 20;
```

Then it fetches each post from the posts service by ID, one call per post.

## Likes

`POST /posts/:id/like` runs `UPDATE posts SET like_count = like_count + 1 WHERE id = $1`. Unlike runs the same with `- 1`. We don't store who liked what, to keep it simple.

## IDs and scaling

Post IDs are `bigserial` from the posts database. When we need to scale, we'll shard the `timeline` table by hashing `post_id`.

## Caching

A single Redis instance (no persistence, no replica) stores user sessions and caches each user's fully rendered feed for 24 hours.

## Images

Served by the posts service at `GET /posts/:id/image`, which reads the `bytea` column and streams it back.
