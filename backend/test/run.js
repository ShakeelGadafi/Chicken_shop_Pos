// Runs the tests against chicken_pos_test, never the development data.
import { spawnSync } from 'node:child_process';

const url = 'postgresql://postgres@127.0.0.1:5440/chicken_pos_test';
const env = {
  ...process.env,
  NODE_ENV: 'test',
  DATABASE_URL: url,
  DATABASE_URL_UNPOOLED: url,
  JWT_SECRET: 'test-secret-test-secret-test-secret',
  CORS_ORIGIN: 'http://localhost:5173',
  SHOP_PASSWORD: 'test shop password',
};
const run = (cmd) => spawnSync(cmd, { env, stdio: 'inherit', shell: true }).status || 0;
process.exit(run('npx prisma migrate deploy') || run('node --test --test-concurrency=1 "test/*.test.js"'));
