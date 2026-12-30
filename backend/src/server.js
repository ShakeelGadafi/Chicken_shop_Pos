import { app, phoneApp } from './app.js';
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

// The shop can work without it, so a problem here does not stop the backend.
if (env.PHONE_PORT) {
  phoneApp.listen(env.PHONE_PORT, '0.0.0.0', (err) => {
    if (err) return logger.error('Phones cannot send photos', { message: err.message });
    logger.info(`Phones can send photos on port ${env.PHONE_PORT}`);
  });
}
