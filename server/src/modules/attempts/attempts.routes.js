const express = require('express');

function createAttemptsRouter({ attemptsService, rateLimiter = null } = {}) {
  const router = express.Router();
  const limitMiddleware = rateLimiter || ((_req, _res, next) => next());

  router.get('/', async (_req, res, next) => {
    try {
      const attempts = await attemptsService.listAttempts();
      res.status(200).json({ attempts });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id', async (req, res, next) => {
    try {
      const attempt = await attemptsService.getAttemptById(req.params.id);
      res.status(200).json({ attempt });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id/weak-spots/:questionId/passage', async (req, res, next) => {
    try {
      const passage = await attemptsService.getWeakSpotPassage(req.params.id, req.params.questionId);
      res.status(200).json({ passage });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:id/weak-spots/:questionId/explain', limitMiddleware, async (req, res, next) => {
    try {
      const result = await attemptsService.explainWeakSpot(req.params.id, req.params.questionId);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post('/:id/weak-spots/:questionId/follow-up', limitMiddleware, async (req, res, next) => {
    try {
      const followUp = await attemptsService.generateFollowUp(req.params.id, req.params.questionId);
      res.status(201).json({ followUp });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:id/follow-up/:followUpId/submit', async (req, res, next) => {
    try {
      const attempt = await attemptsService.submitFollowUp(
        req.params.id,
        req.params.followUpId,
        req.body?.selectedIndex
      );
      res.status(201).json({ attempt });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = {
  createAttemptsRouter,
};
