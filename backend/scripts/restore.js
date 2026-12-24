// Restores a backup into a new database, so the present data is never overwritten.
//   npm run restore -- "E:\POS backup\chicken-pos-20261224-210000.dump" chicken_pos_restored
// To use it, point DATABASE_URL and DATABASE_URL_UNPOOLED in .env at the new database and start the backend again.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { pgEnv, pgTool } from '../src/config/postgres.js';

if (existsSync('.env')) process.loadEnvFile('.env');
const [file, database] = process.argv.slice(2);
if (!file || !existsSync(file) || !/^[a-z][a-z0-9_]*$/.test(database ?? '')) {
  console.error('Usage: npm run restore -- "<backup file>" <new database name, small letters>');
  process.exit(1);
}
const run = (tool, args) => execFileSync(pgTool(tool), args, { env: pgEnv(), stdio: 'inherit' });
run('createdb', [database]); // fails if it already exists
run('pg_restore', ['--exit-on-error', '--no-owner', '-d', database, file]);
console.log(`Restored into the new database ${database}.`);
