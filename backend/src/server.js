import { app } from './app.js';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { emptyBin } from './services/photo.service.js';

app.listen(env.PORT, env.HOST, (err) => {
  if (err) {
    logger.error('Could not start', { message: err.message });
    process.exit(1);
  }
  logger.info(`Backend running on ${env.HOST}:${env.PORT}`);
  emptyBin(); // photos that could not be deleted from R2 last time
});
