import winston from 'winston';
import { env } from './env.js';

// Console only: the host collects it, and its disk is wiped on every deploy.
export const logger = winston.createLogger({
  silent: env.NODE_ENV === 'test',
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.errors({ stack: true }),
    winston.format.json(),
  ),
  transports: [new winston.transports.Console()],
});
