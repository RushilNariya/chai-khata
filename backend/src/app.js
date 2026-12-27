const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const env = require('./config/env');
const db = require('./db');
const authRoutes = require('./routes/auth');
const adminRoutes = require('./routes/admin');
const memberRoutes = require('./routes/member');
const orderRoutes = require('./routes/orders');
const khataRoutes = require('./routes/khata');
const backupRoutes = require('./routes/backup');
const syncRoutes = require('./routes/sync');
const analyticsRoutes = require('./routes/analytics');

function createApp() {
  const app = express();

  app.use(helmet());
  app.use(
    cors({
      origin: env.corsOrigin === '*' ? '*' : env.corsOrigin.split(',').map((s) => s.trim()),
      credentials: false,
    })
  );
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', async (_req, res) => {
    try {
      const dbConnected = await db.healthCheck();
      res.json({
        status: dbConnected ? 'ok' : 'degraded',
        dbType: db.type,
        dbConnected,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      res.status(503).json({
        status: 'error',
        dbType: db.type,
        dbConnected: false,
        error: err.message,
      });
    }
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api/member', memberRoutes);
  app.use('/api/orders', orderRoutes);
  app.use('/api/khata', khataRoutes);
  app.use('/api/backup', backupRoutes);
  app.use('/api/sync', syncRoutes);
  app.use('/api/analytics', analyticsRoutes);

  app.use((_req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    console.error('[API Error]', err);
    res.status(err.status || 500).json({
      error: err.message || 'Internal server error',
    });
  });

  return app;
}

module.exports = { createApp };
