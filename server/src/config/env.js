const path = require('path');
const dotenv = require('dotenv');

let envLoaded = false;

function loadEnv() {
  if (!envLoaded) {
    dotenv.config({ path: path.resolve(__dirname, '../../.env'), quiet: true });
    envLoaded = true;
  }
}

function toPositiveInt(value, fallback) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function getConfig(overrides = {}) {
  loadEnv();

  return {
    nodeEnv: overrides.nodeEnv ?? process.env.NODE_ENV ?? 'development',
    port: toPositiveInt(overrides.port ?? process.env.PORT, 5000),
    frontendUrl: overrides.frontendUrl ?? process.env.FRONTEND_URL ?? 'http://localhost:5173',
    mongoUri: overrides.mongoUri ?? process.env.MONGO_URI ?? '',
    redisUrl: overrides.redisUrl ?? process.env.REDIS_URL ?? '',
    pineconeApiKey: overrides.pineconeApiKey ?? process.env.PINECONE_API_KEY ?? '',
    pineconeIndex: overrides.pineconeIndex ?? process.env.PINECONE_INDEX ?? '',
    pineconeNamespace: overrides.pineconeNamespace ?? process.env.PINECONE_NAMESPACE ?? 'demo-workspace',
    groqApiKey: overrides.groqApiKey ?? process.env.GROQ_API_KEY ?? '',
    groqModel: overrides.groqModel ?? process.env.GROQ_MODEL ?? 'llama-3.3-70b-versatile',
    aiRateLimitMax: toPositiveInt(
      overrides.aiRateLimitMax ?? process.env.AI_RATE_LIMIT_MAX,
      10
    ),
    aiRateLimitWindowSeconds: toPositiveInt(
      overrides.aiRateLimitWindowSeconds ?? process.env.AI_RATE_LIMIT_WINDOW_SECONDS,
      60
    ),
  };
}

module.exports = {
  getConfig,
};
