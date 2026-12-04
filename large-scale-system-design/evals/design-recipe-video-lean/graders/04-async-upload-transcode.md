---
type: llm
focus: trace
weight: 1
---

design.md has uploads go from the client directly to object storage or to a managed video service's direct-upload endpoint (a presigned, signed or resumable URL), never streamed through the API servers, and has transcoding run asynchronously (a managed video service or a worker), with completion reported back by webhook, event or job, never inside the API request.
