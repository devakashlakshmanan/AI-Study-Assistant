const express = require('express');

function createAiRouter({ aiService, rateLimiter = null } = {}) {
  const router = express.Router();
  const limitMiddleware = rateLimiter || ((_req, _res, next) => next());

  router.post('/:id/ask', limitMiddleware, async (req, res, next) => {
    try {
      const result = await aiService.askNote(req.params.id, req.body?.question);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = {
  createAiRouter,
};
