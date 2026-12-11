const express = require('express');

function createQuizzesRouter({ quizzesService, attemptsService = null, rateLimiter = null } = {}) {
  const router = express.Router();
  const limitMiddleware = rateLimiter || ((_req, _res, next) => next());

  router.get('/', async (_req, res, next) => {
    try {
      const quizzes = await quizzesService.listQuizzes();
      res.status(200).json({ quizzes });
    } catch (err) {
      next(err);
    }
  });

  router.post('/', async (req, res, next) => {
    try {
      const quiz = await quizzesService.createManualQuiz(req.body || {});
      res.status(201).json({ quiz });
    } catch (err) {
      next(err);
    }
  });

  router.post('/generate', limitMiddleware, async (req, res, next) => {
    try {
      const { noteId, title } = req.body || {};
      const quiz = await quizzesService.generateAiQuiz(noteId, { title });
      res.status(201).json({ quiz });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id', async (req, res, next) => {
    try {
      const quiz = await quizzesService.getQuizById(req.params.id);
      res.status(200).json({ quiz });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/:id', async (req, res, next) => {
    try {
      const quiz = await quizzesService.updateQuiz(req.params.id, req.body || {});
      res.status(200).json({ quiz });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/:id', async (req, res, next) => {
    try {
      const result = await quizzesService.deleteQuiz(req.params.id);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  if (attemptsService) {
    router.post('/:id/submit', async (req, res, next) => {
      try {
        const attempt = await attemptsService.submitQuizAttempt(req.params.id, req.body?.answers);
        res.status(201).json({ attempt });
      } catch (err) {
        next(err);
      }
    });
  }

  return router;
}

module.exports = {
  createQuizzesRouter,
};
