// Runs every test file at the same time, each against its own chicken_pos_test_* database, never the development data.
import { spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';

const run = (cmd, env) =>
  new Promise((resolve) => {
    let output = '';
    const child = spawn(cmd, { env: { ...process.env, ...env }, shell: true });
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (d) => (output += d));
    child.on('close', (code) => resolve({ failed: code !== 0, output }));
  });

const files = readdirSync('test').filter((f) => f.endsWith('.test.js'));
const results = await Promise.all(
  files.map(async (file) => {
    const url = `postgresql://postgres@127.0.0.1:5440/chicken_pos_test_${file.split('.')[0]}?connection_limit=5`;
    const env = {
      NODE_ENV: 'test',
      DATABASE_URL: url,
      DATABASE_URL_UNPOOLED: url,
      JWT_SECRET: 'test-secret-test-secret-test-secret',
      CORS_ORIGIN: 'http://localhost:5173',
      SHOP_PASSWORD: 'test shop password',
    };
    const migrated = await run('npx prisma migrate deploy', env); // also creates the database
    const result = migrated.failed ? migrated : await run(`node --test test/${file}`, env);
    console.log(`\n=== ${file}\n${result.output}`);
    return result;
  }),
);
process.exit(results.some((r) => r.failed) ? 1 : 0);
