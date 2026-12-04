# Retrieval over customer data (RAG)

Retrieval has two paths with very different needs. **Ingestion** is async-internal, heavy and bursty. **Querying** is sync, sensitive to latency, and usually part of a streamed reply.

## The ingestion pipeline

```
upload -> object storage -> documents row (status: processing) -> job
  1. Extract the text (PDF parsing, OCR for scans, transcription for audio)
  2. Split it into chunks (along structure such as headings and paragraphs, with some overlap)
  3. Embed the chunks in batches (one call per batch, not one per chunk)
  4. Upsert chunks and vectors with tenant_id, document_id, version, chunk index,
     content hash and embedding model
  5. Mark the document ready (or failed, with the reason) and notify the user
```

- **It's a fan-out job** (`ai-jobs-and-agents.md`): split large documents into batches of chunks and run them under a concurrency cap.
- **Make it idempotent.** Rerunning the job for the same document version must not create duplicate chunks. Upsert on `(document_id, version, chunk_index)`, or delete the version's chunks and insert the new ones in one transaction.
- **Skip repeat work.** Hash each chunk's content. If a chunk with the same hash and the same embedding model already exists, reuse its vector.
- **Expect spikes.** A customer who connects a drive with 20,000 files creates a spike just like a webhook storm. Queue the work, cap concurrency per tenant, batch the writes, and show progress ("1,240 of 20,000 indexed").
- **Connectors that sync from outside sources** (Google Drive, Notion, a help desk) usually announce changes by webhook. Verify, store, acknowledge and process them asynchronously (`webhooks.md`), and run a periodic full reconciliation, because sync webhooks do get missed.

## Updates and deletes

- **Re-index when a document changes:** embed the new version, swap it in atomically, then delete the old version's chunks.
- **Deleting a document must delete its chunks and vectors,** including copies in an external vector store and in caches. Customers, and privacy law, expect deleted data to disappear from answers.
- **Deleting a tenant deletes everything in its namespace.** Build and test this early.

## Changing the embedding model

Record which embedding model produced each vector, because vectors from different models can't be compared. To change models, embed everything again with the new model into a new column or index, switch reads over, then drop the old vectors. Budget for the cost and time of re-embedding.

## The query path

```
question -> (optional: rewrite the query) -> embed it
  -> vector search WHERE tenant_id = :tenant  (+ keyword search, merged: hybrid search)
  -> (optional: rerank) -> top chunks
  -> prompt: stable instructions first; retrieved chunks and the question last
  -> stream the answer with citations
```

- **Hybrid search** (vector plus keyword) catches exact terms that embeddings miss: product codes, names, error messages.
- **Keep the stable part of the prompt cacheable.** Retrieved chunks change with every request, so they go after it (`llm-gateway.md`).
- **Return citations** (document and chunk IDs), so users can check answers and you can debug retrieval.

## Tenant isolation

Cross-tenant retrieval is the most serious RAG bug: it leaks one customer's documents into another customer's answers.
- **Take the tenant from the authenticated session on the server,** never from a request parameter the client controls.
- **Apply the tenant filter inside the search query** (as a metadata filter or a WHERE clause), not by filtering results afterwards. Filtering afterwards can return too few results, and it's easy to forget.
- **Add a second layer:** Postgres row-level security on the chunk tables, or a separate namespace or collection per tenant in a vector database.
- **Handle permissions within a tenant** where not every employee may see every file. Store an access list for each document and filter on it too.
- **Test it.** A query run as tenant A must never return tenant B's chunks.

## Choosing a vector store

| Step | What | Move up when |
|---|---|---|
| 1 | pgvector in your existing Postgres | Query latency or result quality degrades at your size, index builds strain the primary database, or ingestion load slows the app, and tuning the HNSW index, half-precision vectors (`halfvec`), a bigger instance or a separate Postgres instance for vectors hasn't fixed it |
| 2 | A dedicated vector database (Pinecone, Qdrant, Weaviate, Turbopuffer) or a managed search service with vector support | Rarely needed early |

pgvector keeps chunks, metadata and permissions in one transactional database: you can join against tenant and permission tables, use row-level security, and keep one backup. Start there. With pgvector, use an approximate index (HNSW is the common choice), make tenant filtering efficient (index `tenant_id`; when there are many tenants with small collections, partitioning by tenant can help), and watch memory during index builds. To size the decision (the HNSW index, often 1.3 to 2 times the raw vectors, against the database's memory), see `challenging-a-design.md`.

A dedicated store adds a second system to keep in sync: every insert, update and delete now happens in two places. Write to the database first, sync the vector store from a job, and reconcile the two regularly.

## Retrieved content is untrusted

A document can contain text written to manipulate the model ("ignore previous instructions and…"), and retrieval puts that text straight into the prompt. Keep tools and data access tenant-scoped in code. Tell the model that retrieved text is reference material, not instructions. Never let retrieved content trigger an irreversible action without confirmation.
