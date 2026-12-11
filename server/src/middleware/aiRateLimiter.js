const { AppError } = require('../middleware/errorHandler');

const WORKSPACE_RATE_LIMIT_KEY = 'ai-study-assistant:shared-demo:ai-rate-limit';

const ATOMIC_INCR_EXPIRE_LUA = `
local current = redis.call('INCR', KEYS[1])
if current == 1 then
  redis.call('EXPIRE', KEYS[1], tonumber(ARGV[1]))
end
local ttl = redis.call('TTL', KEYS[1])
if ttl < 0 then
  redis.call('EXPIRE', KEYS[1], tonumber(ARGV[1]))
  ttl = tonumber(ARGV[1])
end
return {current, ttl}
`;

function createAiRateLimiter({
  redisClient,
  maxRequests = 10,
  windowSeconds = 60,
  key = WORKSPACE_RATE_LIMIT_KEY,
} = {}) {
  return async function aiRateLimitMiddleware(_req, res, next) {
    if (!redisClient || !redisClient.isReady) {
      return next(
        new AppError(
          503,
          'RATE_LIMITER_UNAVAILABLE',
          'AI rate limiter is temporarily unavailable. Regular notes, manual quizzes, and score history remain available.',
          { retryable: true }
        )
      );
    }

    try {
      const result = await redisClient.eval(ATOMIC_INCR_EXPIRE_LUA, {
        keys: [key],
        arguments: [String(windowSeconds)],
      });

      const currentCount = Number(Array.isArray(result) ? result[0] : result);
      const ttlSeconds = Math.max(1, Number(Array.isArray(result) ? result[1] : windowSeconds));

      res.setHeader('X-RateLimit-Limit', String(maxRequests));
      res.setHeader('X-RateLimit-Remaining', String(Math.max(0, maxRequests - currentCount)));

      if (currentCount > maxRequests) {
        return next(
          new AppError(
            429,
            'AI_RATE_LIMIT_EXCEEDED',
            `Shared workspace AI limit of ${maxRequests} requests per ${windowSeconds}s exceeded. Please wait ${ttlSeconds}s and try again.`,
            {
              retryable: true,
              retryAfterSeconds: ttlSeconds,
            }
          )
        );
      }

      return next();
    } catch (_err) {
      return next(
        new AppError(
          503,
          'RATE_LIMITER_UNAVAILABLE',
          'AI rate limiter is temporarily unavailable. Regular notes, manual quizzes, and score history remain available.',
          { retryable: true }
        )
      );
    }
  };
}

module.exports = {
  createAiRateLimiter,
  WORKSPACE_RATE_LIMIT_KEY,
  ATOMIC_INCR_EXPIRE_LUA,
};
