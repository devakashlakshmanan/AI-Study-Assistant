# API Flow & Endpoints

Base URL in local development: `http://localhost:5000/api` (`VITE_API_BASE_URL`).

## Endpoints

| Method | Path | Rate Limited | Description |
| --- | --- | --- | --- |
| `GET` | `/health` | No | Health check (`status`, `workspace`, `dependencies`) |
| `GET` | `/notes` | No | List notes; supports `?subject=...&search=...` |
| `POST` | `/notes` | No | Create typed note (JSON) or upload `.pdf`/`.txt` (multipart `file`, max 5 MB) |
| `GET` | `/notes/:id` | No | Get note and current-version passages |
| `PATCH` / `PUT` | `/notes/:id` | No | Edit metadata (no re-index) or replace content (new version + re-index) |
| `DELETE` | `/notes/:id` | No | Delete note, chunks, and Pinecone vectors |
| `POST` | `/notes/:id/retry-index` | No | Retry indexing for current version |
| `POST` | `/notes/:id/ask` | **Yes** | Grounded RAG Q&A with validated citations |
| `GET` | `/quizzes` | No | List saved quizzes (answers omitted) |
| `POST` | `/quizzes` | No | Create a manual quiz |
| `POST` | `/quizzes/generate` | **Yes** | Generate 5 grounded MCQs from a ready note |
| `GET` | `/quizzes/:id` | No | Open quiz for taking (`correctIndex` & `explanation` omitted) |
| `PATCH` | `/quizzes/:id` | No | Edit quiz title or questions |
| `DELETE` | `/quizzes/:id` | No | Delete quiz (past attempts remain intact) |
| `POST` | `/quizzes/:id/submit` | No | Grade quiz on server and save `original` attempt |
| `GET` | `/attempts` | No | List score history (`original` and `follow_up` attempts) |
| `GET` | `/attempts/:id` | No | Get attempt details and review snapshot |
| `GET` | `/attempts/:id/weak-spots/:questionId/passage` | No | Load original source passage for a missed generated question |
| `POST` | `/attempts/:id/weak-spots/:questionId/explain` | **Yes** | Generate simpler explanation for missed concept |
| `POST` | `/attempts/:id/weak-spots/:questionId/follow-up` | **Yes** | Generate 1 fresh non-identical follow-up MCQ |
| `POST` | `/attempts/:id/follow-up/:followUpId/submit` | No | Grade follow-up and save separate `follow_up` attempt |

## Key Flows

### 1. Upload & Chunking Flow
1. `POST /api/notes` validates `title` (<=200), `subject` (<=100), and file size (<=5 MB) or typed `content`.
2. `.pdf` files are parsed page-by-page via `pdf-parse` (`PDFParse`); image-only PDFs return `400 IMAGE_ONLY_PDF`.
3. Chunks are saved to `noteChunks` with stable IDs (`{noteId}_v{version}_p{page}_c{idx}`) and upserted to Pinecone.

### 2. Grounded RAG Q&A Flow (`POST /api/notes/:id/ask`)
Request:
```json
{ "question": "What is the speed of light in vacuum?" }
```
Success response (`200`):
```json
{
  "status": "answered",
  "answer": "The speed of light in vacuum is approximately 299,792,458 meters per second.",
  "citations": [
    {
      "chunkId": "6759..._v1_p2_c1",
      "locationLabel": "Page 2",
      "pageNumber": 2,
      "sectionNumber": null,
      "snippet": "...",
      "text": "..."
    }
  ]
}
```
Insufficient evidence (`200`):
```json
{
  "status": "insufficient_evidence",
  "answer": "The selected note does not contain enough information to answer this question.",
  "citations": []
}
```

### 3. Quiz Submission & Fix My Weak Spots Flow
1. `POST /api/quizzes/:id/submit` with `{ "answers": [{ "questionId": "...", "selectedIndex": 0 }] }` grades on the server and stores an `original` attempt (e.g., `4/5`).
2. For a missed question, `GET /api/attempts/:id/weak-spots/:questionId/passage` verifies the note version and returns the exact `NoteChunk`.
3. `POST .../explain` returns a simpler explanation; `POST .../follow-up` returns 1 fresh MCQ (rejecting identical prompts).
4. `POST /api/attempts/:id/follow-up/:followUpId/submit` with `{ "selectedIndex": 1 }` stores a separate `follow_up` attempt (`1/1`) linked via `parentAttemptId`.

## Common Error Codes

All errors return `{ "error": { "code": "...", "message": "..." } }`:
- `400 VALIDATION_ERROR`, `INVALID_ID`, `EMPTY_NOTE_CONTENT`, `UNSUPPORTED_FILE_TYPE`, `IMAGE_ONLY_PDF`, `NO_LINKED_PASSAGE`
- `404 NOTE_NOT_FOUND`, `QUIZ_NOT_FOUND`, `ATTEMPT_NOT_FOUND`, `SOURCE_PASSAGE_UNAVAILABLE`
- `409 NOTE_NOT_READY`, `NOTE_INDEXING_FAILED`
- `413 FILE_TOO_LARGE`
- `422 INSUFFICIENT_MATERIAL`
- `429 AI_RATE_LIMIT_EXCEEDED` (includes `Retry-After` header)
- `503 AI_PROVIDER_UNAVAILABLE`, `AI_MALFORMED_RESPONSE`, `RATE_LIMITER_UNAVAILABLE` (`retryable: true`)
