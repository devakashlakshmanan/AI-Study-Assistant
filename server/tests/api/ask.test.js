const request = require('supertest');
const { createApp } = require('../../src/app');
const { AppError } = require('../../src/middleware/errorHandler');
const { createNotesService } = require('../../src/modules/notes/notes.service');
const { createNotesRouter } = require('../../src/modules/notes/notes.routes');
const { createAiService } = require('../../src/modules/ai/ai.service');
const { createAiRouter } = require('../../src/modules/ai/ai.routes');
const { createInMemoryCollection } = require('../fixtures/inMemoryModels');
const { buildTestPdf } = require('../fixtures/pdfFixture');

function setupAskTestApp({ pineconeAdapter, groqAdapter } = {}) {
  const NoteModel = createInMemoryCollection();
  const NoteChunkModel = createInMemoryCollection();

  const pinecone = pineconeAdapter || {
    indexNote: jest.fn().mockResolvedValue({ upsertedCount: 2 }),
    searchNotePassages: jest.fn().mockResolvedValue([]),
    deleteNoteVectors: jest.fn().mockResolvedValue(undefined),
  };

  const groq = groqAdapter || {
    answerQuestion: jest.fn(),
  };

  const notesService = createNotesService({
    NoteModel,
    NoteChunkModel,
    indexer: pinecone,
  });
  const aiService = createAiService({
    NoteModel,
    NoteChunkModel,
    pineconeAdapter: pinecone,
    groqAdapter: groq,
  });

  const app = createApp({
    routes: {
      '/api/notes': [createNotesRouter(notesService), createAiRouter({ aiService })],
    },
  });

  return { app, pinecone, groq, NoteModel, NoteChunkModel };
}

describe('RAG Ask My Notes API', () => {
  test('answers a grounded question from page 2 with verified citation and rejects unrelated questions', async () => {
    const { app, pinecone, groq } = setupAskTestApp();
    const pdfBuffer = buildTestPdf([
      'Page 1 covers Newton first law of inertia.',
      'Page 2 explains that the speed of light in vacuum is approximately 299792458 meters per second.',
    ]);

    const uploadRes = await request(app)
      .post('/api/notes')
      .field('title', 'Physics Basics')
      .field('subject', 'Physics')
      .attach('file', pdfBuffer, { filename: 'physics.pdf', contentType: 'application/pdf' });

    expect(uploadRes.status).toBe(201);
    const noteId = uploadRes.body.note._id;
    const page2Chunk = uploadRes.body.chunks[1];
    expect(page2Chunk.locationLabel).toBe('Page 2');

    // Mock Pinecone returning page 2 chunk
    pinecone.searchNotePassages.mockResolvedValueOnce([
      { chunkId: page2Chunk.chunkId, score: 0.94, locationLabel: 'Page 2' },
    ]);
    groq.answerQuestion.mockResolvedValueOnce({
      status: 'answered',
      answer: 'The speed of light in vacuum is approximately 299,792,458 meters per second.',
      citationIds: [page2Chunk.chunkId],
    });

    const askRes = await request(app)
      .post(`/api/notes/${noteId}/ask`)
      .send({ question: 'What is the speed of light in vacuum?' });

    expect(askRes.status).toBe(200);
    expect(askRes.body.status).toBe('answered');
    expect(askRes.body.citations).toHaveLength(1);
    expect(askRes.body.citations[0].chunkId).toBe(page2Chunk.chunkId);
    expect(askRes.body.citations[0].locationLabel).toBe('Page 2');
    expect(askRes.body.citations[0].text).toContain('299792458');

    // Unrelated question -> insufficient_evidence
    pinecone.searchNotePassages.mockResolvedValueOnce([
      { chunkId: page2Chunk.chunkId, score: 0.21, locationLabel: 'Page 2' },
    ]);
    groq.answerQuestion.mockResolvedValueOnce({
      status: 'insufficient_evidence',
      answer: 'The selected note does not mention the capital of France.',
      citationIds: [],
    });

    const unrelatedRes = await request(app)
      .post(`/api/notes/${noteId}/ask`)
      .send({ question: 'What is the capital of France?' });

    expect(unrelatedRes.status).toBe(200);
    expect(unrelatedRes.body.status).toBe('insufficient_evidence');
    expect(unrelatedRes.body.citations).toEqual([]);
  });

  test('strips hallucinated citation IDs and falls back to insufficient_evidence when none are valid', async () => {
    const { app, pinecone, groq } = setupAskTestApp();

    const createRes = await request(app)
      .post('/api/notes')
      .send({ title: 'Bio', subject: 'Biology', content: 'DNA is a double helix.' });
    const noteId = createRes.body.note._id;
    const realChunk = createRes.body.chunks[0];

    pinecone.searchNotePassages.mockResolvedValueOnce([{ chunkId: realChunk.chunkId, score: 0.9 }]);
    groq.answerQuestion.mockResolvedValueOnce({
      status: 'answered',
      answer: 'Some answer',
      citationIds: ['hallucinated_chunk_id_999'],
    });

    const res = await request(app)
      .post(`/api/notes/${noteId}/ask`)
      .send({ question: 'What is DNA?' });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('insufficient_evidence');
    expect(res.body.citations).toEqual([]);
  });

  test('returns retryable 503 on AI outage or malformed output while notes CRUD stays usable', async () => {
    const { app, pinecone, groq } = setupAskTestApp();

    const createRes = await request(app)
      .post('/api/notes')
      .send({ title: 'Chem', subject: 'Chemistry', content: 'Water is H2O.' });
    const noteId = createRes.body.note._id;
    const realChunk = createRes.body.chunks[0];

    // Provider outage
    pinecone.searchNotePassages.mockRejectedValueOnce(
      new AppError(503, 'AI_PROVIDER_UNAVAILABLE', 'Pinecone down', { retryable: true })
    );

    const outageRes = await request(app)
      .post(`/api/notes/${noteId}/ask`)
      .send({ question: 'What is water?' });

    expect(outageRes.status).toBe(503);
    expect(outageRes.body.error.code).toBe('AI_PROVIDER_UNAVAILABLE');
    expect(outageRes.body.error.retryable).toBe(true);

    // Malformed model output
    pinecone.searchNotePassages.mockResolvedValueOnce([{ chunkId: realChunk.chunkId, score: 0.9 }]);
    groq.answerQuestion.mockResolvedValueOnce({ unexpected: 'shape' });

    const malformedRes = await request(app)
      .post(`/api/notes/${noteId}/ask`)
      .send({ question: 'What is water?' });

    expect(malformedRes.status).toBe(503);
    expect(malformedRes.body.error.code).toBe('AI_MALFORMED_RESPONSE');
    expect(malformedRes.body.error.retryable).toBe(true);

    // Notes list remains usable during AI outage
    const listRes = await request(app).get('/api/notes');
    expect(listRes.status).toBe(200);
    expect(listRes.body.notes).toHaveLength(1);
  });

  test('preserves note on indexing failure and allows retry-index', async () => {
    const { app, pinecone } = setupAskTestApp();
    pinecone.indexNote.mockRejectedValueOnce(new Error('Pinecone timeout'));

    const createRes = await request(app)
      .post('/api/notes')
      .send({ title: 'History', subject: 'History', content: 'The printing press was invented around 1440.' });

    expect(createRes.status).toBe(201);
    expect(createRes.body.note.indexingStatus).toBe('failed');
    const noteId = createRes.body.note._id;

    // Asking while failed returns 409
    const askFailed = await request(app)
      .post(`/api/notes/${noteId}/ask`)
      .send({ question: 'When was the printing press invented?' });
    expect(askFailed.status).toBe(409);
    expect(askFailed.body.error.code).toBe('NOTE_INDEXING_FAILED');

    // Retry succeeds
    pinecone.indexNote.mockResolvedValueOnce({ upsertedCount: 1 });
    const retryRes = await request(app).post(`/api/notes/${noteId}/retry-index`);
    expect(retryRes.status).toBe(200);
    expect(retryRes.body.note.indexingStatus).toBe('ready');
  });
});
