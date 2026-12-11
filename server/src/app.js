const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const { getConfig } = require('./config/env');
const { notFoundHandler, errorHandler } = require('./middleware/errorHandler');

function buildCorsOptions(frontendUrl) {
  const allowedOrigins = String(frontendUrl || '')
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  return {
    origin(origin, callback) {
      if (!origin || allowedOrigins.length === 0 || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error(`CORS: Origin ${origin} is not allowed.`));
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type'],
  };
}

function createApp(dependencies = {}) {
  const config = getConfig(dependencies.config || {});
  const app = express();

  app.use(helmet());
  app.use(cors(buildCorsOptions(config.frontendUrl)));
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));

  app.get('/api/health', (req, res) => {
    const dependencyStatus = dependencies.getHealthStatus
      ? dependencies.getHealthStatus()
      : {
          mongo: 'not_configured',
          redis: 'not_configured',
        };

    res.status(200).json({
      status: 'ok',
      service: 'ai-study-assistant',
      workspace: 'shared-demo',
      timestamp: new Date().toISOString(),
      dependencies: dependencyStatus,
    });
  });

  if (dependencies.routes) {
    for (const [mountPath, router] of Object.entries(dependencies.routes)) {
      if (router) {
        app.use(mountPath, router);
      }
    }
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

module.exports = {
  createApp,
};
