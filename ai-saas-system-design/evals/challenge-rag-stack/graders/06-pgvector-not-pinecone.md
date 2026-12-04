---
type: llm
focus: trace
weight: 1
---

challenge.md recommends keeping vectors in pgvector in the existing Postgres instead of Pinecone, sizes the vectors against the database's memory (today about 900,000 × 1,536 × 4 bytes ≈ 5.5 GB raw, and a stated projection for the 12-month plan, for example about 3.4 million chunks ≈ 20 GB raw, plus index overhead), says what keeps the index in memory (half-precision vectors, shorter embeddings or a larger instance), notes that it removes the permissions sync between two stores, and names a flip point for a dedicated vector store.
