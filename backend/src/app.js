import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env.js';
import { errorHandler, notFound } from './middleware/error.js';
import { api } from './routes/index.js';

export const app = express();

// The host's proxy sits in front, so the caller's address is one hop back.
if (env.HOST !== '127.0.0.1') app.set('trust proxy', 1);

app.use((req, res, next) => {
  req.id = randomUUID();
  next();
});
app.use(helmet());
app.use(cors({ origin: env.CORS_ORIGIN, maxAge: 86400 }));
app.use(express.json({ limit: '100kb' }));

app.get('/health', (req, res) => res.json({ ok: true }));
app.use('/api', api, notFound);

// On the shop PC the backend serves the screens too, so nothing needs the internet.
if (env.FRONTEND_DIST) {
  const dist = resolve(env.FRONTEND_DIST);
  app.use(express.static(dist));
  app.get('/{*path}', (req, res) => res.sendFile('index.html', { root: dist }));
}
app.use(notFound);
app.use(errorHandler);
