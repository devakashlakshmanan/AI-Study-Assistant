const { createClient } = require('redis');

async function createRedisConnection(redisUrl) {
  if (!redisUrl) {
    return null;
  }

  const client = createClient({
    url: redisUrl,
    socket: {
      reconnectStrategy(retries) {
        if (retries > 5) {
          return new Error('Redis reconnect attempts exhausted');
        }
        return Math.min(retries * 200, 2000);
      },
    },
  });

  client.on('error', (err) => {
    if (process.env.NODE_ENV !== 'test') {
      console.error('Redis client error:', err.message);
    }
  });

  try {
    await client.connect();
  } catch (err) {
    console.error('Initial Redis connection failed (regular CRUD remains available):', err.message);
  }

  return client;
}

async function disconnectRedis(client) {
  if (client && client.isOpen) {
    await client.quit().catch(() => client.disconnect());
  }
}

function getRedisStatus(client) {
  if (!client) return 'not_configured';
  return client.isReady ? 'connected' : 'disconnected';
}

module.exports = {
  createRedisConnection,
  disconnectRedis,
  getRedisStatus,
};
