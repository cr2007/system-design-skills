# Streaming model responses

## When to stream

Stream whenever a user watches a reply being written: chat, inline drafting, explanations. Streaming doesn't make generation faster, but the first words arrive in about a second instead of after the whole reply. For users, that's the difference between "fast" and "broken". Don't stream short calls nobody reads (classification), or background work nobody is watching.

## The path

```
browser <- SSE / chunked HTTP (or WebSocket) <- your function <- provider stream <- model
```

Server-Sent Events (SSE) over plain HTTP are the usual choice. They're one-way, they work from serverless functions, and most AI SDKs can produce them. Use WebSockets only when you need two-way real-time traffic (voice, collaborative editing), and run them on a persistent service.

## Serverless constraints

- **Duration.** The function stays alive for the whole stream, so the stream counts against the function's maximum duration. A long answer, a slow model, or a reasoning model that thinks for minutes can hit the limit. Set the duration limit on purpose, and cap output tokens for each task.
- **Billing.** Some platforms bill wall-clock time for the whole stream; others bill only active CPU time. Waiting on tokens is cheap under CPU billing and adds up under wall-clock billing. Check which one your platform uses.
- **Buffering.** Some proxies, CDNs, frameworks and compression middleware buffer responses, so the user gets the whole reply at once at the end. Test streaming end to end on the deployed platform, not just locally, and turn off buffering or compression for the streaming route if needed.
- **Edge runtimes.** On some platforms they start faster or stream for longer, but they restrict which libraries you can use (some database drivers won't run there). Check what the route needs.

## Saving the conversation

- **Before calling the model,** save the user's message and a placeholder assistant message with status `generating`. The conversation then survives a crash, and the UI can show that a reply is in progress.
- **Don't hold a database connection or transaction open during the stream.** Connect, write, release; stream; then connect again to write the final text, usage and status, and release. A connection held for a 60-second stream is a connection that 100 concurrent users can't share (`databases-and-pooling.md`).
- **At the end,** save the final content, the usage (most providers send token counts in the last stream event), the stop reason and the model. If the stream fails partway, save what arrived with status `incomplete`, along with the error.

## Disconnects and the stop button

Decide for each feature:
- **Cancel the provider call.** This is the right default for chat. When the client disconnects or presses stop, cancel the request to the provider so you stop paying for tokens nobody will read, and save the partial reply as stopped.
- **Keep generating.** This suits long, valuable outputs such as reports, documents and code. Move generation off the request (the resumable pattern below), so a closed tab or a flaky mobile connection doesn't lose the work.

Make sure a disconnect actually reaches the provider call, by wiring the request's abort signal through to it. Many frameworks don't do this by default.

## The resumable pattern

For generations that must survive a disconnect, or that run longer than a request can:
1. The request creates a job and immediately returns a generation ID.
2. A worker makes the model call and appends chunks to a store as they arrive: a Redis stream, a pub/sub channel, or a database table written in batches (every few hundred milliseconds, not on every token).
3. The client subscribes to the generation ID and receives chunks from a given position. When it reconnects, it resumes from the last position it saw.
4. When the reply is complete, the worker writes the final message and closes the stream.

This also removes the timeout problem, because the worker can be a persistent service or a durable job runner that isn't bound by the request's duration limit.

## Errors partway through a stream

- A stream can fail after it starts (the provider is overloaded, a rate limit hits, the network drops). By then the HTTP status has already been sent as 200, so send an error event inside the stream, and make the client handle it: keep the partial text and show a retry button.
- Retrying a half-finished stream means starting the generation again, and paying for the input again. Retry automatically only if the stream failed early; otherwise let the user decide.

## Long-running work isn't a stream

Don't hold an HTTP stream open for an agent run or a pipeline that might take many minutes. Run it as a background job (`ai-jobs-and-agents.md`), and stream progress events (step started, tool used, partial results) from the job's store using the resumable pattern.

## Real-time voice

Speech-to-speech and live voice agents need persistent, two-way connections (WebSockets or WebRTC) and low latency. Run them on a persistent service, or use the provider's real-time infrastructure. Serverless functions fit them badly. Keep metering and limits in the gateway, exactly as for text.
