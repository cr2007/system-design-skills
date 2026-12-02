# Usage, cost and billing

## Why AI SaaS is different

Every AI action has a variable cost that you pay the provider, set by the tokens going in and out. A flat price with unlimited use loses money on heavy users. A free tier attracts scripted abuse. A bug in an agent loop can spend in an hour what a customer pays in a year. Metering, limits and billing are core architecture, not an add-on.

## What each pricing model needs

| Pricing | What to build |
|---|---|
| Flat subscription | Fair-use limits per plan (requests or tokens per day or month) enforced in the gateway, plus a usage ledger to spot heavy users |
| Tiers with quotas | Quota counters per tenant per period, clear "you've used 80%" messages, and an upgrade path |
| Prepaid credits | A credit ledger, reserve-and-settle on every call, and purchases confirmed by the checkout webhook |
| Usage-based (metered) | A usage ledger, aggregation, usage reported to the billing provider, and spend alerts and caps that customers can set |

## The usage ledger

An append-only table with one row per model call, written by the gateway:

```sql
CREATE TABLE usage_events (
  id             bigserial   PRIMARY KEY,
  request_id     text        NOT NULL UNIQUE,   -- idempotency: one row per call
  tenant_id      bigint      NOT NULL,
  user_id        bigint,
  feature        text        NOT NULL,          -- e.g. 'chat', 'summary', 'ingest'
  model          text        NOT NULL,
  input_tokens   int         NOT NULL,
  cached_tokens  int         NOT NULL DEFAULT 0,
  output_tokens  int         NOT NULL,
  cost_micros    bigint      NOT NULL,          -- your cost, from a versioned price table
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX usage_events_tenant_time_idx ON usage_events (tenant_id, created_at);
```

- **Take token counts from the usage fields in the provider's response** (for streams, from the final event), not from estimates. Check how your provider reports cached tokens. On Anthropic's API, for example, `input_tokens` excludes cached tokens, which are reported separately as cache reads and cache writes.
- **Compute cost from a price table you version** (model, token type, price, effective date), because prices change.
- **Never update rows.** A correction is a new row. Aggregates, such as per tenant per day, are derived from the ledger.

## Enforce limits before the call

1. Look up the tenant's remaining quota or credit balance. Cache it for speed, but keep the source of truth in the database.
2. Estimate the cost of this call. The input size is known, and the output is capped by the maximum token setting.
3. Reserve the estimate atomically, for example `UPDATE balances SET available = available - :est WHERE tenant_id = :t AND available >= :est`. If the balance is too low, the update matches no row. Reserving stops concurrent requests from all passing the check and overspending together.
4. Call the model.
5. Settle: record the usage event, release the reservation and deduct the actual cost. If the call failed without using tokens, release the whole reservation.

- **Reservations that never settle** (because a request crashed) expire, and a sweeper job releases them.
- **Set hard caps at every level:** per request (maximum tokens and maximum input size), per tenant per day (a circuit breaker that pauses AI features and alerts you), and provider-side spend limits as the last line of defense.

## Reporting usage to the billing provider

- **Keep billing API calls off the request path.** Aggregate from the ledger and report in batches (hourly, say) with idempotency keys, so a retry never double-bills. Stripe, for example, accepts usage as meter events with identifiers for deduplication.
- **Reconcile at the end of each period.** Compare what you reported with your ledger, and fix and investigate any differences.
- **Subscription state comes back by webhook** (plan changes, cancellations, failed payments). Update entitlements idempotently (`webhooks.md`). Entitlements then set the quotas the gateway enforces.
- **Credit purchases** follow the payment pattern. The checkout redirect grants credits optimistically, the payment webhook is the source of truth, and the credit-ledger entry is keyed by the payment event so it's added only once.

## Unit economics

- **Estimate the cost of each key action:** (uncached input × input price) + (cached input × cached price) + (output × output price), multiplied by the number of model calls per action (agents and pipelines make several). Compare the estimate with measured ledger data once you're live.
- **Track cost per tenant against revenue per tenant,** and alert when a tenant's margin turns negative.
- **When margins are thin,** try these levers roughly in order: prompt caching for repeated prefixes; trimming input (less history, fewer retrieved chunks); smaller models for simple steps (measured first); batch APIs for work that can wait; output caps; and finally plan limits and pricing changes.

## Abuse

- **Free tiers:** require email verification, consider requiring a card on file for higher limits, rate limit by user, IP and device, and keep free usage tightly capped.
- **Input size caps:** a 2-million-token paste is a cost attack.
- **Watch for scripted patterns:** a constant request rate, identical prompts, shared accounts, and leaked keys if you offer an API.
- **Your provider's usage policies cover what your users do.** Moderate inputs where the product invites misuse.
