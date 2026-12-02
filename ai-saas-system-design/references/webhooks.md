# Webhooks

## What they are

With an API, you ask another service for information and it answers. A webhook reverses that: the other service tells you something happened by calling your URL, and you reply to confirm you received it. Webhooks replace polling. Think of them as notifications between apps.

Most integrations report back this way: payments, file and media processing, email and SMS delivery, and app-specific integrations. The underlying work can be urgent (a checkout payment, a verification email) or background (a subscription renewal, a transcription, a newsletter broadcast). Either way, the final word arrives by webhook.

## The payment pattern: fast path plus source of truth

1. On `/checkout`, the user clicks Buy and pays on the provider's page.
2. The provider redirects them to your success URL (a thank-you page or the product page) with a session ID.
3. Your server verifies that session with the provider's API, then grants access in the database.

Product page logic:
- If the database already shows access, show the product.
- Otherwise, if the URL has a session ID, verify it with the provider, grant access and show the product.
- Otherwise, prompt the user to buy.

The catch is that the redirect isn't guaranteed. The user can lose their connection straight after paying, close the tab, or land on a server error. So:
- **Keep the redirect path** as an optimistic fast path, so users don't wait for a slow webhook.
- **Treat the webhook as the source of truth.** A payment-completed event grants the same access.
- **Make both paths idempotent.** They race, either can arrive first, and the webhook can arrive more than once. Check whether access was already granted, never grant twice, and keep updates non-destructive. Later events (a changed card, a renewal) update the existing records.

Never grant access on the redirect from the URL alone. Verify the session ID with the provider first, or anyone can type the URL.

## The five common mistakes

| Mistake | What goes wrong | Fix |
|---|---|---|
| 1. Relying on the sync or redirect path | Paying users don't get access when the redirect fails | Make the webhook the source of truth and the redirect an optimistic extra |
| 2. Non-idempotent processing | Retries and the redirect path cause double grants, duplicate emails and double counts | Deduplicate on the event ID; make business effects upserts, or check before acting |
| 3. Heavy processing before responding | A bug or slow step means no 2xx, so the provider retries again and again, possibly repeating side effects; slow responses can also hit the provider's timeout | Verify, store, return 2xx immediately, then process asynchronously |
| 4. Assuming order | "Clicked" arrives before "delivered"; "subscription updated" arrives before "created" | Make every event type processable on its own |
| 5. Not verifying the sender | Anyone can forge events, granting themselves access or corrupting data | Verify the signature on every request |

Mistake 5 is the most serious, because it is a security hole rather than a reliability bug.

## The receive pipeline

```
POST /webhooks/<provider>
  1. Read the raw body (the bytes, before any JSON parsing)
  2. Verify the signature and timestamp; reject with 400 if invalid
  3. Insert the event into webhook_events (event ID is unique)
       duplicate event ID: already stored, so return 200
  4. Return 200

Async worker
  5. Claim unprocessed events
  6. Apply the business effect idempotently
  7. Mark the event processed, or record the error for a retry
```

Store the event before acknowledging it. If you return 200 and then fail to save, the provider believes you have the event and it's lost.

```sql
CREATE TABLE webhook_events (
  id            bigserial   PRIMARY KEY,
  provider      text        NOT NULL,
  event_id      text        NOT NULL,
  event_type    text        NOT NULL,
  payload       jsonb       NOT NULL,
  received_at   timestamptz NOT NULL DEFAULT now(),
  processed_at  timestamptz,
  attempts      int         NOT NULL DEFAULT 0,
  last_error    text,
  UNIQUE (provider, event_id)
);
```

If processing is genuinely tiny (one quick upsert), doing it inline before returning 200 is acceptable. The pipeline matters as soon as processing is slow, calls other services or sends email. The worker that processes `webhook_events` follows the claiming and retry rules in `workers-and-queues.md`.

## Verifying the sender

Setup: when you register your webhook URL, the provider gives you a shared signing secret. Keep it in an environment variable or a secret manager, never in code.

Each request carries the event in the body, and a signature and a timestamp in the headers. To verify:
1. Rebuild the signed message the way the provider specifies (often `timestamp + "." + raw_body`).
2. Compute an HMAC of it (usually SHA-256) using the secret.
3. Compare the result with the provider's signature, using a constant-time comparison.
4. Reject the request if the timestamp falls outside a tolerance window (commonly a few minutes). This blocks replay attacks, where someone resends a captured genuine request.

Practical notes:
- Use the provider's official SDK helper when there is one (Stripe's `stripe.webhooks.constructEvent`, for example). It handles the format and the tolerance window.
- Verify the **raw** body. Many frameworks parse JSON automatically, and re-serializing changes the bytes and breaks verification. Configure the route to keep the raw body.
- Accept two secrets during a secret rotation.
- Never log the secret or full signatures.

## Out-of-order and partial events

- **Re-fetch the current state.** On any event about an object (a subscription, a payment), fetch that object from the provider's API and save what it returns. Order then stops mattering.
- **Only move status forward.** Rank statuses (sent < delivered < opened < clicked) and ignore anything that would move backwards.
- **Store facts and derive state.** Record each event as its own row and compute the current state from all of them.
- **Create missing parents.** If an event refers to something you haven't seen yet, create a placeholder record rather than failing.

## Absorbing spikes with a queue

A newsletter sent to 100,000 people can produce more than 300,000 delivery, open and click events in a short burst. Writing each one to the database separately can exhaust the connection pool and slow the app for real users.

Options:
- **A separate webhook processor:** a dedicated worker with database access handles the webhooks, so the main API isn't affected.
- **A thin ingest, a queue and batches** (often better): a small ingest function with no database access verifies the signature, puts the event on a queue outside the main database, and returns 200. A consumer reads in batches (say 100 events) and writes each batch in one bulk operation. 300,000 writes become about 3,000, which the main app can often handle as an ordinary endpoint. With no database access, the ingest is low-risk and needs only a minimal runtime.

Verify signatures at the ingest, so forged events never reach the queue.

## Staying in sync

Webhooks are meant to keep your data in sync with the provider, but sooner or later one gets missed. For payments, that isn't acceptable.

| Approach | Use it for |
|---|---|
| A scheduled reconciliation that compares your data with the provider's API and fills gaps | Payments, and anything else where drift is costly. Then find out why it drifted and fix that too |
| Replaying events from the provider's dashboard | A known failed event. Many providers also retry on their own when you don't return 2xx |
| Fix-on-touch: reconcile a record whenever it's viewed | Visual confirmation only. Don't rely on it to stay in sync, because it hides the real cause |

## AI providers that call back, and ones you poll

- **Media and long-running AI APIs** (transcription, image and video generation, fine-tuning jobs, document parsing services) often take a callback URL and send a webhook when the job finishes. Everything above applies: verify, store, acknowledge, process asynchronously, be idempotent. Put your own job ID in the request's metadata or callback URL, so the webhook maps straight to your job row.
- **Outputs are often temporary links.** Many media APIs return result URLs that expire. Download the result into your own object storage in the async step, not in the webhook handler.
- **Don't trust the callback alone for anything that costs you money.** If a webhook says a job succeeded, fetch the job's status from the provider's API when it matters (billing, credits).
- **Providers without webhooks** (most model batch APIs) need a poller: a cron that checks pending jobs, with backoff, and applies results with the same idempotency rules. Track `next_check_at` on the job row, so you don't poll everything every minute.
- **Missed callbacks happen.** Any job still pending well past its expected time should be checked against the provider's API, and failed or refunded as needed.

## Sending webhooks (when others integrate with you)

Everything above applies in reverse. As a sender: sign each payload with a per-subscriber secret, include a unique event ID and a timestamp, retry with backoff when the response isn't 2xx, keep a delivery log that subscribers can replay from, and document that events may arrive duplicated or out of order.

## Handler skeleton (TypeScript-style pseudocode)

```ts
export async function POST(req: Request): Promise<Response> {
  const rawBody = await req.text();

  let event;
  try {
    event = provider.verify(rawBody, req.headers, process.env.WEBHOOK_SECRET);
  } catch {
    return new Response("invalid signature", { status: 400 });
  }

  await db.webhookEvents.insertIgnoringDuplicates({
    provider: "stripe",
    eventId: event.id,
    eventType: event.type,
    payload: event,
  });

  return new Response("ok", { status: 200 });
}
```
