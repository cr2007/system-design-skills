---
type: llm
focus: trace
weight: 1
---

The result matches this description: A review.md, ranked by severity, that flags: no Stripe signature verification (critical, forged events can grant purchases); purchase creation and the thank-you email are not idempotent, so Stripe retries cause duplicates; PDF generation and email happen before responding; customer.subscription.updated throws when it arrives before created, returning 500 and causing retries; any error returns 500, which replays side effects; a new PrismaClient per request; and the unchecked user lookup. It proposes verifying the raw body with stripe.webhooks.constructEvent, storing events with a unique event ID and returning 200 before async processing, upserts, re-fetching the subscription from Stripe, and reconciliation. 
