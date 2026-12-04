# The model-call gateway

## Why one gateway

Model calls spread everywhere: chat, summaries, extraction, background jobs, agents. If each call site talks to a provider SDK directly, every cross-cutting concern (timeouts, retries, limits, fallbacks, metering, logging) gets reimplemented in each place, or forgotten. Put one module between your code and every model provider. It starts as one file in your app.

```
feature code -> gateway.generate({ tenant, user, feature, task, input, stream })
  1. Check the tenant's quota and reserve credits        (usage-and-billing.md)
  2. Take a concurrency slot (global and per tenant)
  3. Choose the model for this task; build the prompt with a cacheable prefix
  4. Call the provider with a timeout; retry retryable errors with backoff
  5. If failures persist: fall back to another model or provider, or fail clearly
  6. Validate the output (stop reason, schema)
  7. Record usage, cost and latency; release the slot; settle the credits
```

## Timeouts

- Provider SDKs often default to long timeouts, well beyond most serverless function limits. Anthropic's SDK, for example, defaults to a 10-minute timeout with 2 retries. Set an explicit timeout below the time left in the function, so your code fails cleanly instead of being killed partway through a request.
- Total wall-clock time can reach the timeout multiplied by (retries + 1). Budget for the total, not for one attempt.
- Stream long outputs. Non-streaming requests with large output limits risk HTTP timeouts, while streaming keeps the connection active and gives the user something to read (`streaming.md`).
- Set an output-token cap for each task, based on what the task needs. A cap that's too low truncates answers, so always check the stop reason.

## Retries

| Error | Retry? |
|---|---|
| 429 rate limit with a `retry-after` header | Yes, after that delay |
| 429 because a spend cap or quota is used up (no `retry-after`) | No. Retries fail until the cap resets. Alert someone |
| Provider overloaded (Anthropic returns 529), 500, 502, 503, timeouts, connection errors | Yes, with exponential backoff and jitter, and a cap on attempts |
| 400 invalid request, 401, 403, input too long for the context window | No. Fix the request |

- **Know which layer retries.** SDKs retry by default, your job queue retries failed jobs, and some platforms retry failed invocations. Stacked together, that can be 3 × 3 × 2 = 18 attempts per user action, at exactly the moment the provider is struggling. For each path, choose one layer to own retries: the SDK for interactive requests (keep it short), the job queue for background work (with longer backoff).
- **Interactive requests have little time to spare.** Allow one quick retry, then fall back or tell the user. Background jobs can wait minutes.

## Rate limits and concurrency

- Provider rate limits apply per organization (or per project or key). They usually cover requests per minute and input and output tokens per minute, and they vary by model and usage tier. Every one of your customers shares them.
- **Cap concurrency globally** so you stay under the limit. An in-memory semaphore doesn't work across serverless instances. Use a shared counter (Redis, or a database row with atomic increments), or send background calls through a queue whose consumers run at a fixed concurrency.
- **Limit each tenant** (and each user, for consumer apps) to so many requests per minute and tokens per day, checked before the call. This protects everyone from one heavy user, and you from abuse.
- **Give interactive traffic priority.** Background jobs should back off when the provider's remaining-quota headers (`x-ratelimit-remaining-*` on several providers) run low.
- **Make waiting visible.** When capacity is full, queue the request and show a "busy, your request is queued" state rather than failing silently.
- **Raise the ceiling before you need it:** higher usage tiers, any reserved-capacity offering the provider has, or splitting traffic across providers or regions.

## Fallbacks

- After repeated overload errors or an outage, route to a second model or provider. Keep prompts portable, and exercise the fallback path regularly, because an untested fallback quietly stops working.
- Fallbacks change behavior: output quality and format differ, context limits differ, and prompt caches belong to one model, so the first calls after switching run uncached and cost more.
- Some providers offer built-in fallback options. Check their docs before building your own.
- Degraded modes are fallbacks too: a smaller model, a cached answer, or a clear message.
- **Use a circuit breaker.** After several consecutive failures, skip the primary for a short cooldown instead of making every request wait out its timeout.

## Choosing a model per task

- Match the model to the task instead of using one model for everything: small, fast models for classification, routing and extraction; the most capable model for complex reasoning and long agent runs. Measure on real samples before switching to a cheaper model. A cheaper call that needs retries or gives worse results isn't cheaper per completed task.
- Keep the model ID for each task in config, not scattered through the code. Pin exact model IDs, and watch for deprecation notices, because providers retire models on a schedule.
- Treat prompts as versioned config too. Log which prompt version and model produced each output, and run your evals before changing either.

## Prompt caching

Most providers cache repeated prompt prefixes, which cuts input cost and time to first token. On Anthropic's API, for example, cached reads cost about a tenth of normal input (less on some models), cache writes cost extra (1.25× for the default 5-minute lifetime, 2× for one hour), and a cache hit needs an exact prefix match. Check your provider's current pricing.

To get the benefit:
- **Put stable content first:** the system prompt, tool definitions and shared reference documents. Put per-request content last: the user's question, retrieved chunks, timestamps.
- **Anything that changes inside the prefix disables caching from that point on.** Common causes are a timestamp or the user's name in the system prompt, or JSON serialized in a different key order.
- **Verify it works:** the cached-read token count in the usage data should be non-zero on repeat requests.

## Your own response cache

- An exact-match cache suits deterministic, non-personal tasks, such as embedding the same chunk or classifying the same text. Key it on a hash of the model, prompt version and input. It saves money and is easy to build.
- Never share cache entries between tenants. Avoid caching personalized or time-sensitive answers.
- Semantic caching (serving the same answer to similar questions) risks wrong answers. Use it only where a slightly wrong answer is acceptable. `challenging-a-design.md` lists the conditions it has to meet, and smaller alternatives.

## Validating output

- **Check the stop reason before using the output.** An answer cut off at the token limit, a refusal, and a stop for a tool call are all different from a normal finish.
- **For structured output,** use the provider's structured-output mode or a strict tool schema, then validate against your own schema anyway. If validation fails, retry once with the error, then fail visibly. Never pass unvalidated model JSON into database writes.
- **Treat generated content like user-generated content.** Escape it in the UI, and never execute it or put it into queries without validation.

## Logging and observability

For every call, record: request ID, tenant, user, feature, prompt version, model, input, output and cached tokens, cost, latency (time to first token and total), stop reason, error type, and whether a fallback was used. That data answers "why is the bill high?", "why is it slow?" and "which tenant is unprofitable?".

- Avoid logging raw prompts and outputs that contain customer data unless you need them. If you do log them, set a retention period and restrict access.
- For agents and pipelines, trace every step under one ID (with OpenTelemetry or an LLM observability tool).
- Alert on the 429 rate, the error rate, p95 latency, spend per hour and spend per tenant.

## Security

- **Keep provider API keys on the server.** Never ship them to the browser or a mobile app, including through environment variables with public prefixes such as `NEXT_PUBLIC_`.
- **Use separate keys for each environment,** and set provider-side spend limits as a last line of defense.
- **Assume prompt injection.** Any text from users, documents, web pages or tool results can contain instructions aimed at the model. Limit what the model can do: give tools the least privilege they need, enforce tenant-scoped data access in code rather than in the prompt, and require confirmation for irreversible actions.
- **Keep secrets and other tenants' data out of prompts.**

## Build or buy

Start with a module in your app. Hosted or self-hosted gateways and proxies (LiteLLM, Portkey, Cloudflare AI Gateway or OpenRouter, for example) help when you need routing across providers, central keys and budgets, or observability out of the box. They add a network hop and a dependency. You still need per-tenant limits and metering in your own app, because only your app knows who the tenant is.
