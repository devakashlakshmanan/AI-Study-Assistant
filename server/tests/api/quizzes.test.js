const request = require('supertest');
const { createApp } = require('../../src/app');
const { createNotesService } = require('../../src/modules/notes/notes.service');
const { createNotesRouter } = require('../../src/modules/notes/notes.routes');
const { createQuizzesService } = require('../../src/modules/quizzes/quizzes.service');
const { createQuizzesRouter } = require('../../src/modules/quizzes/quizzes.routes');
const { createAttemptsService } = require('../../src/modules/attempts/attempts.service');
const { createAttemptsRouter } = require('../../src/modules/attempts/attempts.routes');
const { createInMemoryCollection } = require('../fixtures/inMemoryModels');

function setupQuizTestApp() {
  const NoteModel = createInMemoryCollection();
  const NoteChunkModel = createInMemoryCollection();
  const QuizModel = createInMemoryCollection();
  const AttemptModel = createInMemoryCollection();
  const FollowUpQuestionModel = createInMemoryCollection();

  const indexer = {
    indexNote: jest.fn().mockResolvedValue({ upsertedCount: 2 }),
    deleteNoteVectors: jest.fn().mockResolvedValue(undefined),
  };

  const groqAdapter = {
    generateQuizQuestions: jest.fn(),
    explainConceptSimply: jest.fn(),
    generateFollowUpQuestion: jest.fn(),
  };

  const notesService = createNotesService({ NoteModel, NoteChunkModel, indexer });
  const quizzesService = createQuizzesService({
    QuizModel,
    NoteModel,
    NoteChunkModel,
    groqAdapter,
  });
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
      '/api/notes': createNotesRouter(notesService),
      '/api/quizzes': createQuizzesRouter({ quizzesService, attemptsService }),
      '/api/attempts': createAttemptsRouter({ attemptsService }),
    },
  });

  return { app, groqAdapter };
}

describe('Quizzes, Grading, and Fix My Weak Spots API', () => {
  test('generates 5 grounded MCQs, hides answers before submit, grades 4/5, and completes 1/1 weak-spot follow-up without overwriting original', async () => {
    const { app, groqAdapter } = setupQuizTestApp();

    const noteRes = await request(app)
      .post('/api/notes')
      .send({
        title: 'Cell Biology',
        subject: 'Biology',
        content: 'Mitochondria produce ATP.\n\nRibosomes synthesize proteins.',
      });
    expect(noteRes.status).toBe(201);
    const noteId = noteRes.body.note._id;
    const chunk1 = noteRes.body.chunks[0];
    const chunk2 = noteRes.body.chunks[1];

    const mockQuestions = [
      {
        concept: 'ATP Production',
        prompt: 'Which organelle produces ATP?',
        options: ['Mitochondria', 'Golgi apparatus', 'Lysosome', 'Vacuole'],
        correctIndex: 0,
        explanation: 'Mitochondria generate ATP.',
        sourceChunkId: chunk1.chunkId,
      },
      {
        concept: 'Protein Synthesis',
        prompt: 'Which structure synthesizes proteins?',
        options: ['Ribosome', 'Centriole', 'Peroxisome', 'Nucleolus'],
        correctIndex: 0,
        explanation: 'Ribosomes synthesize proteins.',
        sourceChunkId: chunk2.chunkId,
      },
      {
        concept: 'ATP Energy',
        prompt: 'What molecule do mitochondria primarily produce?',
        options: ['Glucose', 'ATP', 'Starch', 'Cellulose'],
        correctIndex: 1,
        explanation: 'Mitochondria produce ATP.',
        sourceChunkId: chunk1.chunkId,
      },
      {
        concept: 'Ribosome Function',
        prompt: 'What macromolecule is built by ribosomes?',
        options: ['Lipids', 'Proteins', 'DNA', 'Glycogen'],
        correctIndex: 1,
        explanation: 'Ribosomes build proteins.',
        sourceChunkId: chunk2.chunkId,
      },
      {
        concept: 'Organelle Roles',
        prompt: 'Which pair matches organelle to function?',
        options: [
          'Mitochondria - ATP',
          'Ribosome - Osmosis',
          'Vacuole - Photosynthesis',
          'Lysosome - Replication',
        ],
        correctIndex: 0,
        explanation: 'Mitochondria produce ATP.',
        sourceChunkId: chunk1.chunkId,
      },
    ];

    groqAdapter.generateQuizQuestions.mockResolvedValueOnce({
      status: 'ok',
      questions: mockQuestions,
    });

    const genRes = await request(app)
      .post('/api/quizzes/generate')
      .send({ noteId });

    expect(genRes.status).toBe(201);
    const quiz = genRes.body.quiz;
    expect(quiz.questions).toHaveLength(5);
    // Answers and explanations must be omitted before submission
    for (const q of quiz.questions) {
      expect(q.correctIndex).toBeUndefined();
      expect(q.explanation).toBeUndefined();
    }

    // Submit 4 correct, 1 wrong (question 1 wrong: pick index 2 instead of 0)
    const answers = quiz.questions.map((q, idx) => ({
      questionId: q.questionId,
      selectedIndex: idx === 1 ? 2 : mockQuestions[idx].correctIndex,
    }));

    const submitRes = await request(app)
      .post(`/api/quizzes/${quiz._id}/submit`)
      .send({ answers });

    expect(submitRes.status).toBe(201);
    const originalAttempt = submitRes.body.attempt;
    expect(originalAttempt.score).toBe(4);
    expect(originalAttempt.total).toBe(5);
    expect(originalAttempt.attemptType).toBe('original');

    const missedQ = originalAttempt.review.find((r) => !r.isCorrect);
    expect(missedQ).toBeDefined();

    // Open source passage for missed question
    const passageRes = await request(app).get(
      `/api/attempts/${originalAttempt._id}/weak-spots/${missedQ.questionId}/passage`
    );
    expect(passageRes.status).toBe(200);
    expect(passageRes.body.passage.chunkId).toBe(chunk2.chunkId);
    expect(passageRes.body.passage.text).toContain('Ribosomes synthesize proteins');

    // Request simpler explanation
    groqAdapter.explainConceptSimply.mockResolvedValueOnce({
      explanation: 'Think of ribosomes as tiny protein factories inside the cell.',
    });
    const explainRes = await request(app).post(
      `/api/attempts/${originalAttempt._id}/weak-spots/${missedQ.questionId}/explain`
    );
    expect(explainRes.status).toBe(200);
    expect(explainRes.body.explanation).toContain('protein factories');

    // Reject identical follow-up prompt
    groqAdapter.generateFollowUpQuestion.mockResolvedValueOnce({
      concept: 'Protein Synthesis',
      prompt: 'Which structure synthesizes proteins?',
      options: ['Ribosome', 'Centriole', 'Peroxisome', 'Nucleolus'],
      correctIndex: 0,
      explanation: 'Duplicate',
    });
    const dupFollowUp = await request(app).post(
      `/api/attempts/${originalAttempt._id}/weak-spots/${missedQ.questionId}/follow-up`
    );
    expect(dupFollowUp.status).toBe(503);

    // Generate fresh follow-up
    groqAdapter.generateFollowUpQuestion.mockResolvedValueOnce({
      concept: 'Protein Synthesis',
      prompt: 'Where in the cell are amino acids assembled into proteins?',
      options: ['Golgi body', 'Ribosomes', 'Lysosomes', 'Mitochondria'],
      correctIndex: 1,
      explanation: 'Ribosomes assemble amino acids into proteins.',
    });
    const followUpRes = await request(app).post(
      `/api/attempts/${originalAttempt._id}/weak-spots/${missedQ.questionId}/follow-up`
    );
    expect(followUpRes.status).toBe(201);
    expect(followUpRes.body.followUp.correctIndex).toBeUndefined();

    // Submit follow-up -> 1/1
    const followUpSubmit = await request(app)
      .post(`/api/attempts/${originalAttempt._id}/follow-up/${followUpRes.body.followUp.followUpId}/submit`)
      .send({ selectedIndex: 1 });
    expect(followUpSubmit.status).toBe(201);
    expect(followUpSubmit.body.attempt.score).toBe(1);
    expect(followUpSubmit.body.attempt.total).toBe(1);
    expect(followUpSubmit.body.attempt.attemptType).toBe('follow_up');
    expect(String(followUpSubmit.body.attempt.parentAttemptId)).toBe(String(originalAttempt._id));

    // Delete the quiz and verify both attempts persist distinctly
    const delQuiz = await request(app).delete(`/api/quizzes/${quiz._id}`);
    expect(delQuiz.status).toBe(200);

    const historyRes = await request(app).get('/api/attempts');
    expect(historyRes.status).toBe(200);
    expect(historyRes.body.attempts).toHaveLength(2);
    const orig = historyRes.body.attempts.find((a) => a.attemptType === 'original');
    const follow = historyRes.body.attempts.find((a) => a.attemptType === 'follow_up');
    expect(orig.score).toBe(4);
    expect(orig.total).toBe(5);
    expect(follow.score).toBe(1);
    expect(follow.total).toBe(1);
  });

  test('supports manual quiz CRUD and rejects weak-spot passage lookup for manual questions', async () => {
    const { app } = setupQuizTestApp();

    const createRes = await request(app)
      .post('/api/quizzes')
      .send({
        title: 'Manual Math Quiz',
        questions: [
          {
            concept: 'Arithmetic',
            prompt: 'What is 2 + 2?',
            options: ['3', '4', '5', '6'],
            correctIndex: 1,
            explanation: '2 + 2 equals 4.',
          },
        ],
      });

    expect(createRes.status).toBe(201);
    const quizId = createRes.body.quiz._id;
    const qId = createRes.body.quiz.questions[0].questionId;

    const submitRes = await request(app)
      .post(`/api/quizzes/${quizId}/submit`)
      .send({ answers: [{ questionId: qId, selectedIndex: 0 }] });

    expect(submitRes.status).toBe(201);
    expect(submitRes.body.attempt.score).toBe(0);

    const passageRes = await request(app).get(
      `/api/attempts/${submitRes.body.attempt._id}/weak-spots/${qId}/passage`
    );
    expect(passageRes.status).toBe(400);
    expect(passageRes.body.error.code).toBe('NO_LINKED_PASSAGE');
  });

  test('rejects insufficient material and invalid generated sourceChunkId', async () => {
    const { app, groqAdapter } = setupQuizTestApp();

    const noteRes = await request(app)
      .post('/api/notes')
      .send({ title: 'Short Note', subject: 'General', content: 'A single short sentence.' });
    const noteId = noteRes.body.note._id;

    groqAdapter.generateQuizQuestions.mockResolvedValueOnce({
      status: 'insufficient_material',
      reason: 'Not enough facts for 5 questions.',
      questions: [],
    });

    const insufficientRes = await request(app)
      .post('/api/quizzes/generate')
      .send({ noteId });
    expect(insufficientRes.status).toBe(422);
    expect(insufficientRes.body.error.code).toBe('INSUFFICIENT_MATERIAL');

    // Invalid sourceChunkId
    groqAdapter.generateQuizQuestions.mockResolvedValueOnce({
      status: 'ok',
      questions: Array.from({ length: 5 }, (_, i) => ({
        concept: `C${i}`,
        prompt: `Q${i}?`,
        options: ['A', 'B', 'C', 'D'],
        correctIndex: 0,
        explanation: 'Exp',
        sourceChunkId: 'non_existent_chunk',
      })),
    });

    const badChunkRes = await request(app)
      .post('/api/quizzes/generate')
      .send({ noteId });
    expect(badChunkRes.status).toBe(503);
    expect(badChunkRes.body.error.code).toBe('AI_MALFORMED_RESPONSE');
  });
});
