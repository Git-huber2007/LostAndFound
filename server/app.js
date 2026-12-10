import express from 'express';
import compression from 'compression';
import path from 'node:path';
import { config } from './config.js';
import {
  helmetMiddleware,
  corsMiddleware,
  apiRateLimiter,
  xssSanitizer,
} from './middleware/security.js';
import { notFoundHandler, errorHandler } from './middleware/errorHandler.js';
import apiRoutes from './routes/index.js';

/**
 * Builds and configures the Express application (without binding a port, for testability).
 * @returns {import('express').Express}
 */
export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(helmetMiddleware);
  app.use(corsMiddleware);
  app.use(
    compression({
      filter: (req, res) => {
        if (String(res.getHeader('content-type') || '').includes('text/event-stream')) return false;
        return compression.filter(req, res);
      },
    })
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));
  app.use(xssSanitizer);

  // Static assets: frontend, local uploads (with nosniff), and cached campus media
  app.use(express.static(config.publicDir, { maxAge: config.nodeEnv === 'production' ? '1h' : 0 }));
  app.use(
    '/uploads',
    express.static(config.uploadsDir, {
      setHeaders: (res) => {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Disposition', 'inline');
      },
    })
  );
  app.use('/data/images', express.static(path.join(config.dataDir, 'images'), { maxAge: '7d' }));
  app.use('/data/photos', express.static(path.join(config.dataDir, 'photos'), { maxAge: '7d' }));

  // API routes with rate limiting
  app.use('/api', apiRateLimiter, apiRoutes);

  // Unknown API routes return JSON 404
  app.use('/api', notFoundHandler);

  // SPA fallback for client routes
  app.get('*', (_req, res) => {
    res.sendFile(path.join(config.publicDir, 'index.html'));
  });

  app.use(errorHandler);
  return app;
}
