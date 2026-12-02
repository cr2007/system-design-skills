# Media pipelines: upload, processing, streaming and delivery

## The shape

```
Upload -> store the original -> process (validate, transcode, thumbnails, captions, moderation, fingerprinting)
       -> package -> publish to the CDN -> play with adaptive bitrate -> collect playback telemetry
```

Every arrow except the upload request itself is asynchronous. The app servers handle metadata and permissions; the bytes go between devices, object storage, processing workers and the CDN.

## Start with a managed video service

Below stage 2, a managed service (Mux, Cloudflare Stream, api.video, or AWS Elemental MediaConvert with S3 and CloudFront) handles transcoding, packaging and delivery for you. It costs more per minute than running your own pipeline, and far less than a team building one. Move processing in-house when the bill, missing features or control over quality justify it. The rest of this file describes what such a service does, which you need either way to design around it.

## Upload

- **Never send media through your app servers.** The API creates an upload session and returns a presigned URL (or presigned URLs for each part of a multipart upload); the client uploads straight to object storage.
- **Make uploads resumable.** Mobile networks drop. Use multipart uploads (S3), resumable sessions (Google Cloud Storage) or the tus protocol, so a dropped connection resumes from the last part rather than restarting.
- **Upload close to the user:** a regional bucket or an accelerated upload endpoint.
- **Start processing on completion:** a storage event notification (S3 to a queue) or the client calling `complete`. Use both, idempotently keyed on the upload session ID.
- **Validate on the server.** Probe the real container, codecs, duration, resolution and size. Never trust the client's metadata, and reject or quarantine files that don't parse.

## Transcoding

**Why:** devices and networks vary, so one source becomes a ladder of renditions, for example 240p to 1080p (and 4K for long-form). Codecs trade compatibility against efficiency: H.264 plays everywhere; HEVC, VP9 and AV1 cut bandwidth substantially for the same quality, at a much higher encoding cost and with narrower device support.

**Split it into a graph of steps:**
```
probe -> split into chunks at keyframes
      -> transcode each chunk for each rendition (in parallel)
      -> join -> package (HLS, DASH, CMAF) -> thumbnails and preview sprites
      -> captions (speech to text) -> encrypt (DRM, if needed) -> publish
```
Chunked parallel transcoding turns an hour-long encode into minutes, and a failed chunk is retried on its own. Drive the graph with a workflow engine or a step table (`workers-and-queues.md`, `event-streaming.md`). Each step writes its output to a deterministic path, so a retry overwrites rather than duplicates.

**Prioritize:**
- **Publish fast with a low rendition first,** then add the higher ones. Short-video users expect a video to be watchable within a minute or so.
- **Spend expensive encoding where it pays back.** Efficient codecs and per-title tuning cost far more compute, so apply them to content with enough watch time to save more on delivery than the encode costs. Netflix described per-title encoding in 2015; for user-generated platforms the usual rule is to re-encode a video with heavier settings once it becomes popular.
- **Run batch encoding on spot or preemptible machines,** checkpointed per chunk.

At hyperscale, encoding becomes a hardware problem: Google described custom video transcoding chips for YouTube in 2021. That's stage 4, and a reason managed services exist for everyone else.

## Packaging and formats

- **HLS** (`.m3u8` playlists plus media segments) is required for Apple devices. **MPEG-DASH** (`.mpd`) is widely used elsewhere. **CMAF** segments can serve both, halving the stored segment copies.
- **Segment length** of roughly 2 to 6 seconds trades adaptivity and start-up time against request overhead and compression efficiency.
- A master playlist lists the renditions; the player picks one per segment.

## Adaptive bitrate playback

The player measures throughput and buffer level and chooses the rendition for each next segment: drop down when the buffer runs low, climb when bandwidth allows. Start with a conservative rendition for a fast start, then step up. Players such as hls.js, Shaka Player, ExoPlayer (Media3) and AVPlayer implement this. Your job server-side is a good ladder and a fast, reliable CDN.

**Short-video specifics:** while one video plays, the client prefetches the first segment or two of the next few videos in the feed, so each swipe starts instantly. Keep the first segments small, and choose the starting rendition from recently measured throughput.

## Delivery through a CDN

- **Most bytes come from the edge.** Aim for a high cache hit ratio on media. Put an origin shield (a mid-tier cache) in front of object storage, so each segment is fetched from origin once per region, not once per edge location.
- **Make segments immutable.** Content-addressed or versioned URLs allow long TTLs; only manifests for live streams need short ones.
- **Control access** with signed URLs or signed cookies with an expiry, issued per playback session. For premium content, add DRM (Widevine, FairPlay, PlayReady) with a license server; forensic watermarking deters leaks.
- **Multi-CDN** at stage 3: route each session to the best-performing CDN for that region and network, using real-user measurements, and fail over when one degrades. It also helps when negotiating prices.
- **Pre-positioning** works when the catalog is known in advance. Netflix's Open Connect appliances sit inside internet providers' networks and are filled with the titles expected to be popular, during off-peak hours. User-generated platforms can't predict their long tail, so they rely on pull-through caching plus client prefetch.

Delivery is usually the largest cost of a video platform (`capacity-estimation.md`). The levers are cache hit ratio, codec efficiency for popular content, a sensible maximum rendition for small screens, and negotiated CDN pricing.

## Storage tiering

Views follow a steep power law: a small share of videos takes most of the watch time. Keep recent and popular renditions in standard storage, and move old, rarely watched ones to cheaper infrequent-access or archive classes. For the coldest content, consider keeping only the original and one rendition, and re-transcoding on demand if it's ever watched again.

## Live streaming

- **Ingest** over RTMP or SRT from broadcasting software, or WebRTC from browsers and phones
- **Transcode in real time** into a ladder, package into short segments, and deliver through the CDN with short-TTL playlists
- **Latency tiers:** standard HLS or DASH runs roughly 10 to 30 seconds behind live; low-latency HLS or DASH about 2 to 5 seconds; WebRTC under a second, at a much higher cost per viewer. Choose by how interactive the stream is
- **Recording:** write segments to object storage as you go, for replay and highlights
- **Live chat and reactions** are a separate real-time system (`realtime-and-notifications.md`)

## Moderation and rights

- Scan every upload asynchronously before wide distribution: hash matching against known illegal material, ML classifiers for policy violations, and a human review queue for borderline cases
- Fingerprint audio and video to detect copyrighted content
- Use staged visibility: a new upload is visible to its creator (and perhaps a small audience) until the checks pass
- Legal obligations (takedown processes, reporting duties, age rules) are outside this method. Flag them, and design the pipeline so a video can be blocked everywhere within minutes, CDN caches included

## Playback telemetry

Collect quality-of-experience metrics from players: start-up time, rebuffering ratio, average bitrate, errors, broken down by CDN, region, network and device. They drive CDN steering, ladder tuning and alerts, and they're the SLIs for the "watch a video" journey.

## Failure modes

| Scenario | What happens | Mitigation |
|---|---|---|
| A transcode worker dies mid-chunk | That chunk is missing | Retry the chunk alone; deterministic output paths |
| A malformed file crashes the encoder repeatedly | Workers crash-loop | Run encoders sandboxed with time and memory limits; cap attempts; mark the upload invalid and tell the creator |
| A video goes viral before it's cached at the edge | A burst of origin fetches | Origin shield; request coalescing at the CDN; pre-warm the first segments of trending videos |
| The upload drops at 90% | User frustration, wasted bandwidth | Resumable multipart uploads |
| A CDN has a regional outage | Playback fails in that region | Multi-CDN failover, or at least a tested switch to a backup CDN |
| A signed URL expires mid-playback | Playback stops partway | Expiry longer than the content, or the player refreshes its token |
| A takedown is ordered | The content must disappear everywhere | Block at the playback-authorization step, then purge CDN caches |
