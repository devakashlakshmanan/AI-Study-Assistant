const crypto = require('crypto');
const { Attempt } = require('./attempt.model');
const { FollowUpQuestion } = require('./followUpQuestion.model');
const { Quiz } = require('../quizzes/quiz.model');
const { Note } = require('../notes/note.model');
const { NoteChunk } = require('../notes/noteChunk.model');
const { validateAndNormalizeQuestion } = require('../quizzes/quizzes.service');
const { isValidObjectId } = require('../../config/db');
const { AppError } = require('../../middleware/errorHandler');

function assertValidId(id, label = 'attempt') {
  if (!isValidObjectId(id)) {
    throw new AppError(400, 'INVALID_ID', `Invalid ${label} ID format.`);
  }
}

function normalizePromptForComparison(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function createAttemptsService({
  AttemptModel = Attempt,
  FollowUpQuestionModel = FollowUpQuestion,
  QuizModel = Quiz,
  NoteModel = Note,
  NoteChunkModel = NoteChunk,
  groqAdapter = null,
} = {}) {
  async function submitQuizAttempt(quizId, answers) {
    assertValidId(quizId, 'quiz');
    const quiz = await QuizModel.findById(quizId);
    if (!quiz) {
      throw new AppError(404, 'QUIZ_NOT_FOUND', 'Quiz not found.');
    }

    if (!Array.isArray(answers) || answers.length === 0) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Answers array is required.');
    }

    const answerMap = new Map();
    for (const item of answers) {
      if (!item || typeof item !== 'object') {
        throw new AppError(400, 'VALIDATION_ERROR', 'Each answer must be an object.');
      }
      const qId = String(item.questionId ?? '').trim();
      const selectedIndex = Number(item.selectedIndex);
      if (!qId || !Number.isInteger(selectedIndex) || selectedIndex < 0 || selectedIndex > 3) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          'Each answer must include a valid questionId and selectedIndex (0-3).'
        );
      }
      if (answerMap.has(qId)) {
        throw new AppError(400, 'VALIDATION_ERROR', `Duplicate answer for question ${qId}.`);
      }
      answerMap.set(qId, selectedIndex);
    }

    const quizQuestionIds = new Set(quiz.questions.map((q) => q.questionId));
    for (const qId of answerMap.keys()) {
      if (!quizQuestionIds.has(qId)) {
        throw new AppError(400, 'VALIDATION_ERROR', `Unknown questionId: ${qId}.`);
      }
    }
    if (answerMap.size !== quiz.questions.length) {
      throw new AppError(400, 'VALIDATION_ERROR', 'All quiz questions must be answered before submitting.');
    }

    // Look up chunk location labels for linked passages
    const chunkIds = quiz.questions.map((q) => q.sourceChunkId).filter(Boolean);
    const chunks =
      chunkIds.length > 0
        ? await NoteChunkModel.find({ chunkId: { $in: chunkIds } })
        : [];
    const chunkMap = new Map(chunks.map((c) => [c.chunkId, c]));

    let score = 0;
    const selections = [];
    const review = [];

    for (const q of quiz.questions) {
      const selectedIndex = answerMap.get(q.questionId);
      const isCorrect = selectedIndex === q.correctIndex;
      if (isCorrect) score += 1;

      const chunk = q.sourceChunkId ? chunkMap.get(q.sourceChunkId) : null;

      selections.push({
        questionId: q.questionId,
        selectedIndex,
      });

      review.push({
        questionId: q.questionId,
        concept: q.concept || 'General',
        prompt: q.prompt,
        options: q.options,
        selectedIndex,
        correctIndex: q.correctIndex,
        isCorrect,
        explanation: q.explanation || '',
        sourceChunkId: q.sourceChunkId || null,
        sourceNoteVersion: q.sourceNoteVersion ?? null,
        locationLabel: chunk ? chunk.locationLabel : null,
      });
    }

    const attempt = new AttemptModel({
      workspaceId: 'shared-demo',
      quizId: quiz._id,
      quizTitle: quiz.title,
      noteId: quiz.noteId || null,
      attemptType: 'original',
      parentAttemptId: null,
      parentQuestionId: null,
      score,
      total: quiz.questions.length,
      selections,
      review,
    });

    await attempt.save();
    return attempt;
  }

  async function listAttempts() {
    return AttemptModel.find({ workspaceId: 'shared-demo' }).sort({ createdAt: -1 });
  }

  async function getAttemptById(attemptId) {
    assertValidId(attemptId, 'attempt');
    const attempt = await AttemptModel.findById(attemptId);
    if (!attempt) {
      throw new AppError(404, 'ATTEMPT_NOT_FOUND', 'Attempt not found.');
    }
    return attempt;
  }

  async function resolveWeakSpotContext(attemptId, questionId) {
    const attempt = await getAttemptById(attemptId);
    const reviewItem = (attempt.review || []).find((r) => r.questionId === String(questionId));
    if (!reviewItem) {
      throw new AppError(404, 'QUESTION_NOT_FOUND', 'Question not found in this attempt.');
    }

    if (!reviewItem.sourceChunkId) {
      throw new AppError(
        400,
        'NO_LINKED_PASSAGE',
        'This manual question does not have a linked source passage.'
      );
    }

    if (attempt.noteId) {
      const note = await NoteModel.findById(attempt.noteId);
      if (!note || note.currentVersion !== reviewItem.sourceNoteVersion) {
        throw new AppError(
          404,
          'SOURCE_PASSAGE_UNAVAILABLE',
          'The original source passage is no longer available because the note was edited or deleted.'
        );
      }
    }

    const chunk = await NoteChunkModel.findOne({
      chunkId: reviewItem.sourceChunkId,
      version: reviewItem.sourceNoteVersion,
    });

    if (!chunk) {
      throw new AppError(
        404,
        'SOURCE_PASSAGE_UNAVAILABLE',
        'The original source passage is no longer available.'
      );
    }

    return { attempt, reviewItem, chunk };
  }

  async function getWeakSpotPassage(attemptId, questionId) {
    const { reviewItem, chunk } = await resolveWeakSpotContext(attemptId, questionId);
    return {
      chunkId: chunk.chunkId,
      locationLabel: chunk.locationLabel,
      pageNumber: chunk.pageNumber,
      sectionNumber: chunk.sectionNumber,
      text: chunk.text,
      concept: reviewItem.concept,
    };
  }

  async function explainWeakSpot(attemptId, questionId) {
    const { reviewItem, chunk } = await resolveWeakSpotContext(attemptId, questionId);
    const result = await groqAdapter.explainConceptSimply({
      concept: reviewItem.concept,
      questionPrompt: reviewItem.prompt,
      passageText: chunk.text,
      locationLabel: chunk.locationLabel,
    });

    if (!result || typeof result.explanation !== 'string' || !result.explanation.trim()) {
      throw new AppError(
        503,
        'AI_MALFORMED_RESPONSE',
        'AI provider returned an invalid explanation. Please try again.',
        { retryable: true }
      );
    }

    return {
      chunkId: chunk.chunkId,
      locationLabel: chunk.locationLabel,
      concept: reviewItem.concept,
      explanation: result.explanation.trim(),
    };
  }

  async function generateFollowUp(attemptId, questionId) {
    const { attempt, reviewItem, chunk } = await resolveWeakSpotContext(attemptId, questionId);

    const generated = await groqAdapter.generateFollowUpQuestion({
      concept: reviewItem.concept,
      previousPrompt: reviewItem.prompt,
      passageText: chunk.text,
      sourceChunkId: chunk.chunkId,
    });

    let normalized;
    try {
      normalized = validateAndNormalizeQuestion(
        {
          ...generated,
          concept: generated?.concept || reviewItem.concept,
          sourceChunkId: chunk.chunkId,
        },
        {
          requireSourceChunk: true,
          validChunkIds: new Set([chunk.chunkId]),
          noteVersion: chunk.version,
        }
      );
    } catch (err) {
      throw new AppError(
        503,
        'AI_MALFORMED_RESPONSE',
        `Generated follow-up question failed validation: ${err.message}`,
        { retryable: true }
      );
    }

    if (
      normalizePromptForComparison(normalized.prompt) ===
      normalizePromptForComparison(reviewItem.prompt)
    ) {
      throw new AppError(
        503,
        'AI_MALFORMED_RESPONSE',
        'Generated follow-up question was identical to the original question. Please try again.',
        { retryable: true }
      );
    }

    const followUpId = crypto.randomUUID();
    const record = new FollowUpQuestionModel({
      followUpId,
      parentAttemptId: attempt._id,
      parentQuestionId: reviewItem.questionId,
      noteId: attempt.noteId || null,
      concept: normalized.concept,
      prompt: normalized.prompt,
      options: normalized.options,
      correctIndex: normalized.correctIndex,
      explanation: normalized.explanation,
      sourceChunkId: chunk.chunkId,
      sourceNoteVersion: chunk.version,
      locationLabel: chunk.locationLabel,
    });
    await record.save();

    return {
      followUpId,
      parentAttemptId: attempt._id,
      parentQuestionId: reviewItem.questionId,
      concept: record.concept,
      prompt: record.prompt,
      options: record.options,
      sourceChunkId: record.sourceChunkId,
      sourceNoteVersion: record.sourceNoteVersion,
      locationLabel: record.locationLabel,
    };
  }

  async function submitFollowUp(attemptId, followUpId, selectedIndex) {
    assertValidId(attemptId, 'attempt');
    const parentAttempt = await AttemptModel.findById(attemptId);
    if (!parentAttempt) {
      throw new AppError(404, 'ATTEMPT_NOT_FOUND', 'Parent attempt not found.');
    }

    const followUp = await FollowUpQuestionModel.findOne({
      followUpId: String(followUpId || '').trim(),
      parentAttemptId: parentAttempt._id,
    });
    if (!followUp) {
      throw new AppError(404, 'FOLLOW_UP_NOT_FOUND', 'Follow-up question not found.');
    }

    const idx = Number(selectedIndex);
    if (!Number.isInteger(idx) || idx < 0 || idx > 3) {
      throw new AppError(400, 'VALIDATION_ERROR', 'selectedIndex must be an integer between 0 and 3.');
    }

    const isCorrect = idx === followUp.correctIndex;
    const followUpAttempt = new AttemptModel({
      workspaceId: 'shared-demo',
      quizId: parentAttempt.quizId || null,
      quizTitle: `${parentAttempt.quizTitle} (Follow-up)`,
      noteId: parentAttempt.noteId || null,
      attemptType: 'follow_up',
      parentAttemptId: parentAttempt._id,
      parentQuestionId: followUp.parentQuestionId,
      score: isCorrect ? 1 : 0,
      total: 1,
      selections: [{ questionId: followUp.followUpId, selectedIndex: idx }],
      review: [
        {
          questionId: followUp.followUpId,
          concept: followUp.concept,
          prompt: followUp.prompt,
          options: followUp.options,
          selectedIndex: idx,
          correctIndex: followUp.correctIndex,
          isCorrect,
          explanation: followUp.explanation,
          sourceChunkId: followUp.sourceChunkId,
          sourceNoteVersion: followUp.sourceNoteVersion,
          locationLabel: followUp.locationLabel,
        },
      ],
    });

    await followUpAttempt.save();
    return followUpAttempt;
  }

  return {
    submitQuizAttempt,
    listAttempts,
    getAttemptById,
    getWeakSpotPassage,
    explainWeakSpot,
    generateFollowUp,
    submitFollowUp,
  };
}

module.exports = {
  createAttemptsService,
};
