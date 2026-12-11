const { createApp } = require('./app');
const { getConfig } = require('./config/env');
const { connectMongo, disconnectMongo, getMongoStatus } = require('./config/db');
const { createRedisConnection, disconnectRedis, getRedisStatus } = require('./config/redis');
const { createPineconeAdapter } = require('./integrations/pinecone.adapter');
const { createGroqAdapter } = require('./integrations/groq.adapter');
const { createAiRateLimiter } = require('./middleware/aiRateLimiter');
const { createNotesService } = require('./modules/notes/notes.service');
const { createNotesRouter } = require('./modules/notes/notes.routes');
const { createAiService } = require('./modules/ai/ai.service');
const { createAiRouter } = require('./modules/ai/ai.routes');
const { createQuizzesService } = require('./modules/quizzes/quizzes.service');
const { createQuizzesRouter } = require('./modules/quizzes/quizzes.routes');
const { createAttemptsService } = require('./modules/attempts/attempts.service');
const { createAttemptsRouter } = require('./modules/attempts/attempts.routes');

async function startServer() {
  const config = getConfig();

  await connectMongo(config.mongoUri);
  const redisClient = await createRedisConnection(config.redisUrl);

  const pineconeAdapter = createPineconeAdapter({
    apiKey: config.pineconeApiKey,
    indexName: config.pineconeIndex,
    namespace: config.pineconeNamespace,
  });

  const groqAdapter = createGroqAdapter({
    apiKey: config.groqApiKey,
    model: config.groqModel,
  });

  const aiRateLimiter = createAiRateLimiter({
    redisClient,
    maxRequests: config.aiRateLimitMax,
    windowSeconds: config.aiRateLimitWindowSeconds,
  });

  const notesService = createNotesService({ indexer: pineconeAdapter });
  const aiService = createAiService({ pineconeAdapter, groqAdapter });
  const quizzesService = createQuizzesService({ groqAdapter });
  const attemptsService = createAttemptsService({ groqAdapter });

  const app = createApp({
    config,
    getHealthStatus: () => ({
      mongo: getMongoStatus(),
      redis: getRedisStatus(redisClient),
    }),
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

  const server = app.listen(config.port, () => {
    console.log(`AI Study Assistant server listening on port ${config.port}`);
  });

  async function shutdown(signal) {
    console.log(`Received ${signal}. Closing server...`);
    server.close(async () => {
      await disconnectRedis(redisClient);
      await disconnectMongo();
      process.exit(0);
    });
  }

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  return { server, app, redisClient };
}

if (require.main === module) {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}

module.exports = {
  startServer,
};
