const crypto = require('crypto');
const { Quiz } = require('./quiz.model');
const { Note } = require('../notes/note.model');
const { NoteChunk } = require('../notes/noteChunk.model');
const { isValidObjectId } = require('../../config/db');
const { AppError } = require('../../middleware/errorHandler');

function assertValidId(id, label = 'quiz') {
  if (!isValidObjectId(id)) {
    throw new AppError(400, 'INVALID_ID', `Invalid ${label} ID format.`);
  }
}

function validateAndNormalizeQuestion(q, { requireSourceChunk = false, validChunkIds = null, noteVersion = null } = {}) {
  if (!q || typeof q !== 'object') {
    throw new Error('Invalid question object.');
  }

  const prompt = String(q.prompt ?? '').trim();
  if (!prompt) {
    throw new Error('Question prompt is required.');
  }

  if (!Array.isArray(q.options) || q.options.length !== 4) {
    throw new Error('Each question must have exactly 4 options.');
  }

  const options = q.options.map((opt) => String(opt ?? '').trim());
  if (options.some((opt) => !opt)) {
    throw new Error('All 4 options must be non-empty.');
  }

  const distinctOptions = new Set(options.map((opt) => opt.toLowerCase()));
  if (distinctOptions.size !== 4) {
    throw new Error('All 4 options must be distinct.');
  }

  const correctIndex = Number(q.correctIndex);
  if (!Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex > 3) {
    throw new Error('correctIndex must be an integer between 0 and 3.');
  }

  let sourceChunkId = q.sourceChunkId ? String(q.sourceChunkId).trim() : null;
  if (requireSourceChunk) {
    if (!sourceChunkId || !validChunkIds || !validChunkIds.has(sourceChunkId)) {
      throw new Error('Generated question references an invalid or missing sourceChunkId.');
    }
  }

  return {
    questionId: q.questionId ? String(q.questionId) : crypto.randomUUID(),
    concept: String(q.concept ?? 'General').trim() || 'General',
    prompt,
    options,
    correctIndex,
    explanation: String(q.explanation ?? '').trim(),
    sourceChunkId,
    sourceNoteVersion: requireSourceChunk ? noteVersion : q.sourceNoteVersion ?? null,
  };
}

function sanitizeQuizForTaking(quiz) {
  return {
    _id: quiz._id,
    workspaceId: quiz.workspaceId,
    title: quiz.title,
    noteId: quiz.noteId,
    noteVersion: quiz.noteVersion,
    generationType: quiz.generationType,
    questionCount: Array.isArray(quiz.questions) ? quiz.questions.length : 0,
    createdAt: quiz.createdAt,
    updatedAt: quiz.updatedAt,
    questions: (quiz.questions || []).map((q) => ({
      questionId: q.questionId,
      concept: q.concept,
      prompt: q.prompt,
      options: q.options,
      sourceChunkId: q.sourceChunkId,
      sourceNoteVersion: q.sourceNoteVersion,
    })),
  };
}

function createQuizzesService({
  QuizModel = Quiz,
  NoteModel = Note,
  NoteChunkModel = NoteChunk,
  groqAdapter = null,
} = {}) {
  async function createManualQuiz({ title, noteId = null, questions }) {
    const trimmedTitle = String(title ?? '').trim();
    if (!trimmedTitle) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Quiz title is required.');
    }
    if (!Array.isArray(questions) || questions.length === 0) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Quiz must contain at least one question.');
    }

    let resolvedNoteId = null;
    if (noteId) {
      assertValidId(noteId, 'note');
      resolvedNoteId = noteId;
    }

    const normalizedQuestions = questions.map((q) => {
      try {
        return validateAndNormalizeQuestion(q, { requireSourceChunk: false });
      } catch (err) {
        throw new AppError(400, 'VALIDATION_ERROR', err.message);
      }
    });

    const quiz = new QuizModel({
      workspaceId: 'shared-demo',
      title: trimmedTitle,
      noteId: resolvedNoteId,
      noteVersion: null,
      generationType: 'manual',
      questions: normalizedQuestions,
    });
    await quiz.save();
    return sanitizeQuizForTaking(quiz);
  }

  async function generateAiQuiz(noteId, { title } = {}) {
    assertValidId(noteId, 'note');

    const note = await NoteModel.findById(noteId);
    if (!note) {
      throw new AppError(404, 'NOTE_NOT_FOUND', 'Note not found.');
    }
    if (note.indexingStatus === 'failed') {
      throw new AppError(409, 'NOTE_INDEXING_FAILED', 'Note indexing failed. Retry indexing before generating a quiz.');
    }
    if (note.indexingStatus !== 'ready') {
      throw new AppError(409, 'NOTE_NOT_READY', 'Note is not indexed yet. Please wait for indexing to complete.');
    }

    const chunks = await NoteChunkModel.find({
      noteId: note._id,
      version: note.currentVersion,
    }).sort({ chunkIndex: 1 });

    if (!chunks || chunks.length === 0) {
      throw new AppError(422, 'INSUFFICIENT_MATERIAL', 'This note has no passages to generate a quiz from.');
    }

    const validChunkIds = new Set(chunks.map((c) => c.chunkId));
    const generated = await groqAdapter.generateQuizQuestions({
      noteTitle: note.title,
      passages: chunks.slice(0, 12),
    });

    if (!generated || typeof generated !== 'object') {
      throw new AppError(503, 'AI_MALFORMED_RESPONSE', 'AI returned an invalid quiz format.', { retryable: true });
    }

    if (generated.status === 'insufficient_material') {
      throw new AppError(
        422,
        'INSUFFICIENT_MATERIAL',
        generated.reason || 'The selected note does not contain enough distinct facts to generate 5 grounded questions.'
      );
    }

    if (!Array.isArray(generated.questions) || generated.questions.length !== 5) {
      throw new AppError(
        503,
        'AI_MALFORMED_RESPONSE',
        'AI did not return exactly 5 valid questions. Please try again.',
        { retryable: true }
      );
    }

    const validatedQuestions = generated.questions.map((q) => {
      try {
        return validateAndNormalizeQuestion(q, {
          requireSourceChunk: true,
          validChunkIds,
          noteVersion: note.currentVersion,
        });
      } catch (err) {
        throw new AppError(
          503,
          'AI_MALFORMED_RESPONSE',
          `Generated quiz failed validation: ${err.message}`,
          { retryable: true }
        );
      }
    });

    const quizTitle = String(title ?? '').trim() || `${note.title} — Practice Quiz`;
    const quiz = new QuizModel({
      workspaceId: 'shared-demo',
      title: quizTitle,
      noteId: note._id,
      noteVersion: note.currentVersion,
      generationType: 'ai',
      questions: validatedQuestions,
    });
    await quiz.save();

    return sanitizeQuizForTaking(quiz);
  }

  async function listQuizzes() {
    const quizzes = await QuizModel.find({ workspaceId: 'shared-demo' }).sort({ createdAt: -1 });
    return quizzes.map(sanitizeQuizForTaking);
  }

  async function getQuizById(id) {
    assertValidId(id, 'quiz');
    const quiz = await QuizModel.findById(id);
    if (!quiz) {
      throw new AppError(404, 'QUIZ_NOT_FOUND', 'Quiz not found.');
    }
    return sanitizeQuizForTaking(quiz);
  }

  async function updateQuiz(id, { title, questions }) {
    assertValidId(id, 'quiz');
    const quiz = await QuizModel.findById(id);
    if (!quiz) {
      throw new AppError(404, 'QUIZ_NOT_FOUND', 'Quiz not found.');
    }

    if (title !== undefined) {
      const trimmedTitle = String(title ?? '').trim();
      if (!trimmedTitle) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Quiz title cannot be empty.');
      }
      quiz.title = trimmedTitle;
    }

    if (questions !== undefined) {
      if (!Array.isArray(questions) || questions.length === 0) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Quiz must contain at least one question.');
      }
      quiz.questions = questions.map((q) => {
        try {
          return validateAndNormalizeQuestion(q, { requireSourceChunk: false });
        } catch (err) {
          throw new AppError(400, 'VALIDATION_ERROR', err.message);
        }
      });
    }

    await quiz.save();
    return sanitizeQuizForTaking(quiz);
  }

  async function deleteQuiz(id) {
    assertValidId(id, 'quiz');
    const quiz = await QuizModel.findById(id);
    if (!quiz) {
      throw new AppError(404, 'QUIZ_NOT_FOUND', 'Quiz not found.');
    }
    await QuizModel.deleteOne({ _id: quiz._id });
    return { deleted: true, id: String(quiz._id) };
  }

  return {
    createManualQuiz,
    generateAiQuiz,
    listQuizzes,
    getQuizById,
    updateQuiz,
    deleteQuiz,
    sanitizeQuizForTaking,
  };
}

module.exports = {
  createQuizzesService,
  sanitizeQuizForTaking,
  validateAndNormalizeQuestion,
};
