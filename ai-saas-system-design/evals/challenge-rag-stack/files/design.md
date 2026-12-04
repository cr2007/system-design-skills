# Knowbase: architecture proposal (v0.3)

Knowbase answers employees' questions from their company's own documents (Google Drive,
Confluence, Notion), with citations. B2B, priced per seat. Three engineers. Today we run a
Next.js app on Vercel with Postgres on Supabase.

## Targets
- Answers stream, and the first token arrives within 2.5 seconds at p95.
- A newly connected workspace is searchable within an hour of connecting its sources.

## Traffic and data
- 40 customer workspaces at launch (25 to 500 employees each), about 3,000 users in total.
  We plan for about 150 workspaces in 12 months.
- About 5,000 questions a day, 90% between 08:00 and 18:00 UK time. Busiest hour about 900
  questions; busiest minute about 40.
- Answers are typically 300 to 500 tokens.
- About 60,000 documents today, 15 chunks each on average (about 900,000 chunks), embedded at
  1,536 dimensions. About 2,000 documents are added or changed each day. Connecting a new
  workspace imports up to 20,000 documents at once.
- Measured in our prototype, which holds every launch customer's documents: query embedding
  p95 180 ms; pgvector HNSW search over all 900,000 chunks with a workspace filter p95 35 ms; model time to first token p95 1.4 s
  with a prompt of about 6,000 tokens.
- Pilot logs (3 workspaces, 6 weeks): about 8% of questions were near-duplicates of an
  earlier question from the same workspace.

## Proposed components
1. **App:** Next.js on Vercel, API routes, answers streamed to the browser over SSE.
2. **Postgres (Supabase):** users, workspaces, document metadata, conversations.
3. **Pinecone (serverless):** all vectors, one namespace per workspace. A sync job copies
   document permissions from Postgres to Pinecone metadata every 10 minutes.
4. **Semantic cache (Redis with vector search):** embed each question; if a cached question has cosine
   similarity above 0.92, return its cached answer. To maximize the hit rate the cache is
   shared across all workspaces. TTL 7 days.
5. **Kafka (Confluent Cloud):** topics doc-ingest, doc-changed and analytics. Ingestion
   workers on Railway consume doc-ingest and doc-changed (chunk, embed, upsert to Pinecone);
   an analytics loader consumes analytics.
6. **Agents (LangChain):** each question runs through three agents in sequence: a router
   agent decides whether to search the documents, an answer agent writes the answer, and a
   citation-check agent verifies the citations before the answer is shown.
7. **Model calls:** each agent calls the provider SDK directly, with the SDK's default
   retries.
8. **Rate limiting:** none yet; we'll add it after launch.
