import { rateLimit } from 'express-rate-limit';
import { env } from '../config/env.js';

export const limit = (max, minutes) =>
  rateLimit({
    windowMs: minutes * 60_000,
    limit: max,
    skip: () => env.NODE_ENV === 'test',
    message: { code: 'SLOW_DOWN', message: 'Too many tries. Wait a few minutes.' },
  });
