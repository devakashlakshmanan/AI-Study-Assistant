const request = require('supertest');
const { createApp } = require('../../src/app');

describe('GET /api/health', () => {
  test('returns 200 without cloud credentials', async () => {
    const app = createApp({
      config: {
        mongoUri: '',
        redisUrl: '',
        pineconeApiKey: '',
        groqApiKey: '',
      },
    });

    const response = await request(app).get('/api/health');

    expect(response.status).toBe(200);
    expect(response.body.status).toBe('ok');
    expect(response.body.service).toBe('ai-study-assistant');
    expect(response.body.workspace).toBe('shared-demo');
    expect(typeof response.body.timestamp).toBe('string');
  });

  test('returns consistent 404 JSON format for unknown routes', async () => {
    const app = createApp();

    const response = await request(app).get('/api/does-not-exist');

    expect(response.status).toBe(404);
    expect(response.body).toEqual({
      error: {
        code: 'NOT_FOUND',
        message: 'Route not found: GET /api/does-not-exist',
      },
    });
  });
});
