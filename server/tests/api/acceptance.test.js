const request = require('supertest');
const { createApp } = require('../../src/app');
const { AppError } = require('../../src/middleware/errorHandler');
const { createAiRateLimiter } = require('../../src/middleware/aiRateLimiter');
const { createNotesService } = require('../../src/modules/notes/notes.service');
const { createNotesRouter } = require('../../src/modules/notes/notes.routes');
const { createAiService } = require('../../src/modules/ai/ai.service');
const { createAiRouter } = require('../../src/modules/ai/ai.routes');
const { createQuizzesService } = require('../../src/modules/quizzes/quizzes.service');
const { createQuizzesRouter } = require('../../src/modules/quizzes/quizzes.routes');
const { createAttemptsService } = require('../../src/modules/attempts/attempts.service');
const { createAttemptsRouter } = require('../../src/modules/attempts/attempts.routes');
const { createInMemoryCollection } = require('../fixtures/inMemoryModels');
const { buildTestPdf } = require('../fixtures/pdfFixture');

describe('Final Acceptance Check: Full Student Study Workflow', () => {
  test('completes upload -> page 2 Q&A -> insufficient evidence -> 4/5 quiz -> 1/1 weak-spot retry -> distinct score history -> AI outage fallback', async () => {
    const NoteModel = createInMemoryCollection();
    const NoteChunkModel = createInMemoryCollection();
    const QuizModel = createInMemoryCollection();
    const AttemptModel = createInMemoryCollection();
    const FollowUpQuestionModel = createInMemoryCollection();

    let count = 0;
    const redisClient = {
      isReady: true,
      async eval() {
        count += 1;
        return [count, 60];
      },
    };

    const pineconeAdapter = {
      indexNote: jest.fn().mockResolvedValue({ upsertedCount: 2 }),
      searchNotePassages: jest.fn(),
      deleteNoteVectors: jest.fn().mockResolvedValue(undefined),
    };

    const groqAdapter = {
      answerQuestion: jest.fn(),
      generateQuizQuestions: jest.fn(),
      explainConceptSimply: jest.fn(),
      generateFollowUpQuestion: jest.fn(),
    };

    const aiRateLimiter = createAiRateLimiter({ redisClient, maxRequests: 10, windowSeconds: 60 });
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

    // 1. Upload two-page study note
    const twoPagePdf = buildTestPdf([
      'Photosynthesis converts light energy into chemical energy in chloroplasts.',
      'The Calvin cycle occurs in the stroma and fixes carbon dioxide into sugar.',
    ]);

    const uploadRes = await request(app)
      .post('/api/notes')
      .field('title', 'Plant Biology')
      .field('subject', 'Biology')
      .attach('file', twoPagePdf, { filename: 'plant-bio.pdf', contentType: 'application/pdf' });

    expect(uploadRes.status).toBe(201);
    const noteId = uploadRes.body.note._id;
    const page1Chunk = uploadRes.body.chunks[0];
    const page2Chunk = uploadRes.body.chunks[1];

    // 2. Ask question answered on page 2
    pineconeAdapter.searchNotePassages.mockResolvedValueOnce([
      { chunkId: page2Chunk.chunkId, score: 0.95 },
    ]);
    groqAdapter.answerQuestion.mockResolvedValueOnce({
      status: 'answered',
      answer: 'The Calvin cycle occurs in the stroma and fixes carbon dioxide into sugar.',
      citationIds: [page2Chunk.chunkId],
    });

    const askPage2 = await request(app)
      .post(`/api/notes/${noteId}/ask`)
      .send({ question: 'Where does the Calvin cycle occur?' });
    expect(askPage2.status).toBe(200);
    expect(askPage2.body.status).toBe('answered');
    expect(askPage2.body.citations[0].locationLabel).toBe('Page 2');
    expect(askPage2.body.citations[0].text).toContain('stroma');

    // 3. Ask unrelated question -> insufficient_evidence
    pineconeAdapter.searchNotePassages.mockResolvedValueOnce([]);
    const askUnrelated = await request(app)
      .post(`/api/notes/${noteId}/ask`)
      .send({ question: 'Who won the 1998 World Cup?' });
    expect(askUnrelated.status).toBe(200);
    expect(askUnrelated.body.status).toBe('insufficient_evidence');

    // 4. Generate 5 grounded MCQs, answer 1 incorrectly -> 4/5
    const generated = [
      {
        concept: 'Photosynthesis Site',
        prompt: 'Where does photosynthesis occur?',
        options: ['Chloroplasts', 'Mitochondria', 'Nucleus', 'Ribosomes'],
        correctIndex: 0,
        explanation: 'Occurs in chloroplasts.',
        sourceChunkId: page1Chunk.chunkId,
      },
      {
        concept: 'Calvin Cycle Location',
        prompt: 'Where does the Calvin cycle take place?',
        options: ['Thylakoid', 'Stroma', 'Cytoplasm', 'Matrix'],
        correctIndex: 1,
        explanation: 'Calvin cycle occurs in the stroma.',
        sourceChunkId: page2Chunk.chunkId,
      },
      {
        concept: 'Energy Conversion',
        prompt: 'What energy conversion happens in photosynthesis?',
        options: ['Light to chemical', 'Chemical to sound', 'Thermal to nuclear', 'Kinetic to light'],
        correctIndex: 0,
        explanation: 'Converts light to chemical energy.',
        sourceChunkId: page1Chunk.chunkId,
      },
      {
        concept: 'Carbon Fixation',
        prompt: 'What gas does the Calvin cycle fix into sugar?',
        options: ['Oxygen', 'Nitrogen', 'Carbon dioxide', 'Hydrogen'],
        correctIndex: 2,
        explanation: 'Fixes carbon dioxide.',
        sourceChunkId: page2Chunk.chunkId,
      },
      {
        concept: 'Calvin Product',
        prompt: 'What does the Calvin cycle produce from carbon dioxide?',
        options: ['Sugar', 'Urea', 'Lactic acid', 'Ethanol'],
        correctIndex: 0,
        explanation: 'Fixes CO2 into sugar.',
        sourceChunkId: page2Chunk.chunkId,
      },
    ];
    groqAdapter.generateQuizQuestions.mockResolvedValueOnce({ status: 'ok', questions: generated });

    const quizRes = await request(app).post('/api/quizzes/generate').send({ noteId });
    expect(quizRes.status).toBe(201);
    const quiz = quizRes.body.quiz;

    const answers = quiz.questions.map((q, i) => ({
      questionId: q.questionId,
      selectedIndex: i === 1 ? 0 : generated[i].correctIndex, // miss Q2 (Calvin Cycle Location)
    }));

    const submitRes = await request(app).post(`/api/quizzes/${quiz._id}/submit`).send({ answers });
    expect(submitRes.status).toBe(201);
    expect(submitRes.body.attempt.score).toBe(4);
    expect(submitRes.body.attempt.total).toBe(5);
    const originalAttemptId = submitRes.body.attempt._id;
    const missedQ = submitRes.body.attempt.review.find((r) => !r.isCorrect);

    // 5. Open missed concept's passage, take fresh follow-up -> 1/1
    const passageRes = await request(app).get(
      `/api/attempts/${originalAttemptId}/weak-spots/${missedQ.questionId}/passage`
    );
    expect(passageRes.status).toBe(200);
    expect(passageRes.body.passage.locationLabel).toBe('Page 2');

    groqAdapter.generateFollowUpQuestion.mockResolvedValueOnce({
      concept: 'Calvin Cycle Location',
      prompt: 'Which chloroplast region hosts carbon fixation during the Calvin cycle?',
      options: ['Outer membrane', 'Stroma', 'Cristae', 'Vacuole'],
      correctIndex: 1,
      explanation: 'The stroma is where the Calvin cycle takes place.',
    });

    const followUpRes = await request(app).post(
      `/api/attempts/${originalAttemptId}/weak-spots/${missedQ.questionId}/follow-up`
    );
    expect(followUpRes.status).toBe(201);

    const followSubmit = await request(app)
      .post(`/api/attempts/${originalAttemptId}/follow-up/${followUpRes.body.followUp.followUpId}/submit`)
      .send({ selectedIndex: 1 });
    expect(followSubmit.status).toBe(201);
    expect(followSubmit.body.attempt.score).toBe(1);
    expect(followSubmit.body.attempt.total).toBe(1);

    // 6. Refresh Score History and confirm both results remain distinct
    const historyRes = await request(app).get('/api/attempts');
    expect(historyRes.status).toBe(200);
    const orig = historyRes.body.attempts.find((a) => a.attemptType === 'original');
    const follow = historyRes.body.attempts.find((a) => a.attemptType === 'follow_up');
    expect(orig.score).toBe(4);
    expect(orig.total).toBe(5);
    expect(follow.score).toBe(1);
    expect(follow.total).toBe(1);

    // 7. AI provider outage leaves ordinary study functions usable
    pineconeAdapter.searchNotePassages.mockRejectedValueOnce(
      new AppError(503, 'AI_PROVIDER_UNAVAILABLE', 'Provider down', { retryable: true })
    );
    const outageAsk = await request(app).post(`/api/notes/${noteId}/ask`).send({ question: 'Test' });
    expect(outageAsk.status).toBe(503);

    expect((await request(app).get('/api/notes')).status).toBe(200);
    expect((await request(app).get('/api/attempts')).status).toBe(200);
  });
});
