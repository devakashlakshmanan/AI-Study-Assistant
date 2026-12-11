# Database & Vector Indexing Schema

All collections operate in a single `shared-demo` workspace (`workspaceId: "shared-demo"`). User accounts, authentication, and per-user isolation are deferred to a future iteration.

## MongoDB Collections

### 1. `notes` (`server/src/modules/notes/note.model.js`)
Stores note metadata, extracted content, and indexing state.

| Field | Type | Notes |
| --- | --- | --- |
| `workspaceId` | String | Default `"shared-demo"`, indexed |
| `title` | String | Required, max 200 chars, indexed |
| `subject` | String | Required, max 100 chars, compound index `{ subject: 1, updatedAt: -1 }` |
| `sourceType` | String | `"typed" \| "txt" \| "pdf"` |
| `originalFilename` | String \| null | Original uploaded filename |
| `content` | String | Required normalized text |
| `currentVersion` | Number | Starts at `1`, incremented only when content changes |
| `indexingStatus` | String | `"pending" \| "processing" \| "ready" \| "failed"` |
| `indexingError` | String \| null | Last indexing error message |
| `chunkCount` | Number | Number of passages in `currentVersion` |

### 2. `noteChunks` (`server/src/modules/notes/noteChunk.model.js`)
Stores authoritative passage text and page/section references.

| Field | Type | Notes |
| --- | --- | --- |
| `chunkId` | String | Unique stable ID (`{noteId}_v{version}_p{page}_c{idx}` or `_s{section}_c{idx}`) |
| `noteId` | ObjectId | Ref `Note`, indexed |
| `version` | Number | Note version for this passage |
| `chunkIndex` | Number | Order within the note version |
| `pageNumber` | Number \| null | 1-based page number for PDFs |
| `sectionNumber` | Number \| null | 1-based section number for typed/TXT notes |
| `locationLabel` | String | `"Page N"` or `"Section N"` |
| `text` | String | Authoritative passage text |

Compound index: `{ noteId: 1, version: 1, chunkIndex: 1 }`.

### 3. `quizzes` (`server/src/modules/quizzes/quiz.model.js`)
Stores manual and AI-generated quizzes. `correctIndex` and `explanation` are stored here and stripped from quiz-taking API responses.

| Field | Type | Notes |
| --- | --- | --- |
| `workspaceId` | String | Default `"shared-demo"` |
| `title` | String | Required, max 200 chars |
| `noteId` | ObjectId \| null | Ref `Note` (for note-generated quizzes) |
| `noteVersion` | Number \| null | Note version used during generation |
| `generationType` | String | `"manual" \| "ai"` |
| `questions` | Array | `{ questionId, concept, prompt, options[4], correctIndex, explanation, sourceChunkId, sourceNoteVersion }` |

### 4. `attempts` (`server/src/modules/attempts/attempt.model.js`)
Stores immutable score history and review snapshots so editing or deleting a quiz never alters past results.

| Field | Type | Notes |
| --- | --- | --- |
| `workspaceId` | String | Default `"shared-demo"` |
| `quizId` | ObjectId \| null | Ref `Quiz` |
| `quizTitle` | String | Snapshot of quiz title |
| `noteId` | ObjectId \| null | Ref `Note` |
| `attemptType` | String | `"original" \| "follow_up"` |
| `parentAttemptId` | ObjectId \| null | Ref `Attempt` (set for follow-up attempts) |
| `parentQuestionId` | String \| null | Missed `questionId` that triggered the follow-up |
| `score` | Number | Server-calculated score |
| `total` | Number | Total questions (`5` for AI quiz, `1` for follow-up) |
| `selections` | Array | `[{ questionId, selectedIndex }]` |
| `review` | Array | Full question/answer/explanation/citation snapshot |

### 5. `followUpQuestions` (`server/src/modules/attempts/followUpQuestion.model.js`)
Stores generated Fix My Weak Spots follow-up questions server-side until submitted, keeping `correctIndex` hidden from the client.

## Versioning & Cleanup

- **Metadata-only edits** (`title` or `subject` unchanged content): Do not increment `currentVersion` or call Pinecone.
- **Content replacement**: Increments `currentVersion`, deletes old `NoteChunk` records and Pinecone vectors for that `noteId`, inserts new chunks, and re-indexes.
- **Note deletion**: Deletes `Note`, `NoteChunk` records, and Pinecone vectors by `noteId` filter.

## Pinecone Integrated Embeddings Configuration

- **Embedding model**: `llama-text-embed-v2` (Pinecone-hosted integrated embedding index)
- **Field mapping**: `text=chunk_text`
- **Namespace**: `PINECONE_NAMESPACE` (default `demo-workspace`)
- **SDK operations (`@pinecone-database/pinecone@^9.2.0`)**:
  - `index.upsertRecords({ records })` with `{ _id: chunkId, chunk_text, noteId, version, locationLabel }`
  - `index.searchRecords({ query: { inputs: { text }, topK: 5, filter: { noteId: { $eq }, version: { $eq } } }, fields: ['chunk_text', 'noteId', 'version', 'locationLabel'] })`
  - `index.deleteMany({ filter: { noteId: { $eq: noteId } } })`
