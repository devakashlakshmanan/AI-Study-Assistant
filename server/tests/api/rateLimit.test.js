const request = require('supertest');
const { createApp } = require('../../src/app');
const { createAiRateLimiter, WORKSPACE_RATE_LIMIT_KEY } = require('../../src/middleware/aiRateLimiter');
const { createNotesService } = require('../../src/modules/notes/notes.service');
const { createNotesRouter } = require('../../src/modules/notes/notes.routes');
const { createAiService } = require('../../src/modules/ai/ai.service');
const { createAiRouter } = require('../../src/modules/ai/ai.routes');
const { createQuizzesService } = require('../../src/modules/quizzes/quizzes.service');
const { createQuizzesRouter } = require('../../src/modules/quizzes/quizzes.routes');
const { createAttemptsService } = require('../../src/modules/attempts/attempts.service');
const { createAttemptsRouter } = require('../../src/modules/attempts/attempts.routes');
const { createInMemoryCollection } = require('../fixtures/inMemoryModels');

function createMockRedis({ windowSeconds = 60 } = {}) {
  const counts = new Map();
  let ttlRemaining = windowSeconds;
  const mock = {
    isReady: true,
    async eval(_script, { keys }) {
      const k = keys[0];
      const next = (counts.get(k) || 0) + 1;
      counts.set(k, next);
      return [next, ttlRemaining];
    },
    resetWindow() {
      counts.clear();
      ttlRemaining = windowSeconds;
    },
    setTtl(ttl) {
      ttlRemaining = ttl;
    },
  };
  return mock;
}

function setupRateLimitTestApp({ redisClient, maxRequests = 3, windowSeconds = 60 } = {}) {
  const NoteModel = createInMemoryCollection();
  const NoteChunkModel = createInMemoryCollection();
  const QuizModel = createInMemoryCollection();
  const AttemptModel = createInMemoryCollection();
  const FollowUpQuestionModel = createInMemoryCollection();

  const pineconeAdapter = {
    indexNote: jest.fn().mockResolvedValue({ upsertedCount: 1 }),
    searchNotePassages: jest.fn().mockResolvedValue([]),
    deleteNoteVectors: jest.fn().mockResolvedValue(undefined),
  };

  const groqAdapter = {
    answerQuestion: jest.fn().mockResolvedValue({
      status: 'answered',
      answer: 'Sample grounded answer.',
      citationIds: [],
    }),
    generateQuizQuestions: jest.fn().mockResolvedValue({
      status: 'insufficient_material',
      reason: 'Short note',
      questions: [],
    }),
    explainConceptSimply: jest.fn().mockResolvedValue({ explanation: 'Simple explanation' }),
    generateFollowUpQuestion: jest.fn(),
  };

  const aiRateLimiter = createAiRateLimiter({
    redisClient,
    maxRequests,
    windowSeconds,
  });

  const notesService = createNotesService({ NoteModel, NoteChunkModel, indexer: pineconeAdapter });
  const aiService = createAiService({ NoteModel, NoteChunkModel, pineconeAdapter, groqAdapter });
  const quizzesService = createQuizzesService({ QuizModel, NoteModel, NoteChunkModel, groqAdapter });
  const attemptsService = createAttemptsService({
    AttemptModel,
    FollowUpQuestionModel,
    QuizModel,
    NoteModel,
    NoteChunkModel,
    groqAdapter,
  });

  const app = createApp({
    routes: {
      '/api/notes': [
        createNotesRouter(notesService),
        createAiRouter({ aiService, rateLimiter: aiRateLimiter }),
      ],
      '/api/quizzes': createQuizzesRouter({
        quizzesService,
        attemptsService,
        rateLimiter: aiRateLimiter,
      }),
      '/api/attempts': createAttemptsRouter({
        attemptsService,
        rateLimiter: aiRateLimiter,
      }),
    },
  });

  return { app, pineconeAdapter, groqAdapter };
}

describe('Shared Workspace Redis Rate Limiting', () => {
  test('enforces shared budget across AI routes, returns 429 + Retry-After, and resets after window expiry', async () => {
    const redis = createMockRedis({ windowSeconds: 60 });
    const evalSpy = jest.spyOn(redis, 'eval');
    const { app, pineconeAdapter, groqAdapter } = setupRateLimitTestApp({
      redisClient: redis,
      maxRequests: 2,
      windowSeconds: 60,
    });

    const noteRes = await request(app)
      .post('/api/notes')
      .send({ title: 'Rate Note', subject: 'CS', content: 'Redis atomic counters.' });
    const noteId = noteRes.body.note._id;
    const chunkId = noteRes.body.chunks[0].chunkId;

    pineconeAdapter.searchNotePassages.mockResolvedValue([{ chunkId, score: 0.9 }]);
    groqAdapter.answerQuestion.mockResolvedValue({
      status: 'answered',
      answer: 'Redis uses atomic counters.',
      citationIds: [chunkId],
    });

    // Request 1: /ask (uses 1 of 2)
    const r1 = await request(app).post(`/api/notes/${noteId}/ask`).send({ question: 'What does Redis use?' });
    expect(r1.status).toBe(200);
    expect(r1.headers['x-ratelimit-limit']).toBe('2');
    expect(r1.headers['x-ratelimit-remaining']).toBe('1');
    expect(evalSpy.mock.calls[0][1].keys).toEqual([WORKSPACE_RATE_LIMIT_KEY]);

    // Request 2: /quizzes/generate (uses 2 of 2)
    const r2 = await request(app).post('/api/quizzes/generate').send({ noteId });
    expect(r2.status).toBe(422); // Hit handler, returned insufficient_material
    expect(r2.headers['x-ratelimit-remaining']).toBe('0');

    // Request 3: /ask should be blocked with 429 before calling provider
    const callsBefore = groqAdapter.answerQuestion.mock.calls.length;
    redis.setTtl(42);
    const r3 = await request(app).post(`/api/notes/${noteId}/ask`).send({ question: 'Another question' });
    expect(r3.status).toBe(429);
    expect(r3.headers['retry-after']).toBe('42');
    expect(r3.body.error.code).toBe('AI_RATE_LIMIT_EXCEEDED');
    expect(groqAdapter.answerQuestion.mock.calls.length).toBe(callsBefore);

    // Window expires -> requests allowed again
    redis.resetWindow();
    const r4 = await request(app).post(`/api/notes/${noteId}/ask`).send({ question: 'After expiry' });
    expect(r4.status).toBe(200);
  });

  test('returns retryable 503 on Redis outage while keeping CRUD, manual quizzes, and score history usable', async () => {
    const downRedis = { isReady: false };
    const { app } = setupRateLimitTestApp({ redisClient: downRedis, maxRequests: 10 });

    // Regular note CRUD works
    const noteRes = await request(app)
      .post('/api/notes')
      .send({ title: 'Offline Note', subject: 'Math', content: 'Pythagorean theorem.' });
    expect(noteRes.status).toBe(201);
    const noteId = noteRes.body.note._id;

    // Metered AI route fails with 503 RATE_LIMITER_UNAVAILABLE
    const askRes = await request(app)
      .post(`/api/notes/${noteId}/ask`)
      .send({ question: 'What is the theorem?' });
    expect(askRes.status).toBe(503);
    expect(askRes.body.error.code).toBe('RATE_LIMITER_UNAVAILABLE');
    expect(askRes.body.error.retryable).toBe(true);

    // Manual quiz creation & score history remain usable
    const quizRes = await request(app)
      .post('/api/quizzes')
      .send({
        title: 'Manual Quiz',
        questions: [
          {
            prompt: '1 + 1 = ?',
            options: ['1', '2', '3', '4'],
            correctIndex: 1,
          },
        ],
      });
    expect(quizRes.status).toBe(201);

    const attemptsRes = await request(app).get('/api/attempts');
    expect(attemptsRes.status).toBe(200);
  });
});
