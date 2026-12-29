import { app } from './app.js';
import { env } from './config/env.js';
import { logger } from './config/logger.js';

app.listen(env.PORT, env.HOST, (err) => {
  if (err) {
    logger.error('Could not start', { message: err.message });
    process.exit(1);
  }
  logger.info(`Backend running on ${env.HOST}:${env.PORT}`);
});
