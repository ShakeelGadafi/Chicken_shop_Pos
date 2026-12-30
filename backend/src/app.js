import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env.js';
import { idText } from './logic/schemas.js';
import { errorHandler, notFound } from './middleware/error.js';
import { api } from './routes/index.js';
import { phone } from './routes/phone.js';
import { readPhoto } from './services/item.service.js';

export const app = express();

// The host's proxy sits in front, so the caller's address is one hop back.
if (env.HOST !== '127.0.0.1') app.set('trust proxy', 1);

app.use((req, res, next) => {
  req.id = randomUUID();
  next();
});
// blob: is the preview of a photo that is not saved yet.
app.use(helmet({ contentSecurityPolicy: { directives: { 'img-src': ["'self'", 'data:', 'blob:'] } } }));
app.use(cors({ origin: env.CORS_ORIGIN, maxAge: 86400 }));
app.use(express.json({ limit: '100kb' }));

app.get('/health', (req, res) => res.json({ ok: true }));
app.use('/api', api, notFound);
app.use('/phone', phone);

// Open to anyone, because an <img> cannot send a login. They are only photos of what the shop sells.
app.get('/photos/:id', async (req, res) => {
  const photo = await readPhoto(idText.safeParse(req.params.id).data ?? 0);
  if (!photo) return res.sendStatus(404);
  res.set({ 'Cache-Control': 'public, max-age=31536000, immutable', 'Cross-Origin-Resource-Policy': 'cross-origin' });
  res.type('jpeg').send(photo);
});

// On the shop PC the backend serves the screens too, so nothing needs the internet.
if (env.FRONTEND_DIST) {
  const dist = resolve(env.FRONTEND_DIST);
  app.use(express.static(dist));
  app.get('/{*path}', (req, res) => res.sendFile('index.html', { root: dist }));
}
app.use(notFound);
app.use(errorHandler);

/** For PHONE_PORT: the page of the phone, and nothing else of the shop. */
export const phoneApp = express();
phoneApp.use('/phone', phone);
phoneApp.use(notFound);
phoneApp.use(errorHandler);
