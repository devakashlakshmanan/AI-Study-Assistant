# Architecture

AI Study Assistant is built as a shared-demo MERN workspace (React + Vite frontend, Express + Node.js backend, MongoDB Atlas, Redis, Pinecone integrated embeddings, and Groq LLM). Authentication and multi-user account isolation are intentionally deferred outside this build.

## High-Level System Diagram

```mermaid
flowchart TD
  Client["React + Vite Frontend (client/)"] -->|HTTP JSON / Multipart| API["Express API (server/src/app.js)"]
  API -->|Notes, Chunks, Quizzes, Attempts| Mongo["MongoDB Atlas (Mongoose)"]
  API -->|Atomic Lua Rate Limiter| Redis["Redis / Memurai"]
  API -->|Upsert & Search Records| Pinecone["Pinecone (Integrated Embeddings)"]
  API -->|Grounded Q&A, Quiz Gen, Weak Spots| Groq["Groq Chat Completions"]
```

## Module Responsibilities

- **`server/src/app.js`**: `createApp(dependencies)` configures `helmet`, `cors`, JSON body limits, `/api/health`, module routers, 404 handling, and centralized error handling without opening network connections on import.
- **`server/src/server.js`**: Loads environment variables, connects MongoDB Atlas and Redis, instantiates Pinecone/Groq adapters and the Redis rate limiter, starts the HTTP listener on `PORT`, and handles graceful `SIGINT`/`SIGTERM` shutdown.
- **`server/src/modules/notes/`**: Manages notes CRUD, TXT/PDF/typed text extraction (`pdf-parse` `PDFParse` with per-page boundaries), chunking with stable IDs, versioning, and indexing status (`pending`, `processing`, `ready`, `failed`).
- **`server/src/modules/ai/`**: Implements grounded Q&A (`POST /api/notes/:id/ask`), retrieving passages from Pinecone filtered by `noteId` and `currentVersion`, loading authoritative text from MongoDB `NoteChunk`, and validating returned `citationIds` against the retrieved set.
- **`server/src/modules/quizzes/`**: Supports manual quiz CRUD and AI generation of 5 grounded MCQs (`POST /api/quizzes/generate`), omitting `correctIndex` and `explanation` from quiz-taking responses.
- **`server/src/modules/attempts/`**: Grades quiz submissions server-side, stores review snapshots, and powers **Fix My Weak Spots** (source passage lookup, simpler explanation, and non-duplicate follow-up questions stored separately as `follow_up` attempts).
- **`server/src/integrations/`**: Isolates `pinecone.adapter.js` and `groq.adapter.js` behind clean interfaces for test mocking.

## Redis Strategy

Redis is used exclusively for **shared workspace atomic rate limiting** on expensive AI operations (`POST /api/notes/:id/ask`, `POST /api/quizzes/generate`, `POST /api/attempts/:id/weak-spots/:questionId/explain`, and `POST /api/attempts/:id/weak-spots/:questionId/follow-up`).

- **Key**: `ai-study-assistant:shared-demo:ai-rate-limit`
- **Mechanism**: An atomic Lua script (`INCR` + `EXPIRE` on first increment + `TTL` check) ensures concurrent requests and multiple backend instances share the exact same budget (`AI_RATE_LIMIT_MAX=10` per `AI_RATE_LIMIT_WINDOW_SECONDS=60`).
- **Why rate limiting**: Prevents runaway AI provider costs in a public shared-demo workspace without adding redundant cache invalidation complexity.

## Failure Behavior

- **AI Provider Outage or Malformed Output**: Returns HTTP `503` (`AI_PROVIDER_UNAVAILABLE` or `AI_MALFORMED_RESPONSE`, `retryable: true`). Existing notes, manual quizzes, and score history remain usable.
- **Indexing Failure**: Preserves the note in MongoDB with `indexingStatus: "failed"` and `indexingError`, allowing idempotent retries via `POST /api/notes/:id/retry-index`.
- **Redis Outage**: Metered AI endpoints return HTTP `503` (`RATE_LIMITER_UNAVAILABLE`, `retryable: true`) before calling AI providers. Regular note CRUD, manual quizzes, and score history remain available.
