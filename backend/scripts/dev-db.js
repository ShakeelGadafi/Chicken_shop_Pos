// Starts a private PostgreSQL for development in .devdb, on port 5440.
// It has no password, so it listens on this PC only and must never hold real shop data.
import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const data = join(root, '.devdb');
const port = '5440';

const bin = ['16', '17', '18']
  .map((v) => `C:/Program Files/PostgreSQL/${v}/bin`)
  .find((dir) => existsSync(`${dir}/initdb.exe`));
if (!bin) throw new Error('PostgreSQL 16 or newer was not found in C:/Program Files/PostgreSQL');

// stdio must not be piped for pg_ctl start: the server would keep the pipe open and we would never return.
const run = (exe, args) => execFileSync(join(bin, `${exe}.exe`), args, { stdio: 'ignore' });

if (!existsSync(join(data, 'PG_VERSION'))) {
  run('initdb', ['-D', data, '-U', 'postgres', '-A', 'trust', '-E', 'UTF8', '--locale=C']);
}
if (spawnSync(join(bin, 'pg_ctl.exe'), ['status', '-D', data]).status !== 0) {
  run('pg_ctl', ['start', '-w', '-D', data, '-l', join(data, 'server.log'), '-o', `-p ${port} -c listen_addresses=127.0.0.1`]);
}

const psql = (sql) =>
  execFileSync(join(bin, 'psql.exe'), ['-h', '127.0.0.1', '-p', port, '-U', 'postgres', '-tAc', sql], { encoding: 'utf8' }).trim();
for (const name of ['chicken_pos', 'chicken_pos_test']) {
  if (!psql(`SELECT 1 FROM pg_database WHERE datname = '${name}'`)) psql(`CREATE DATABASE ${name}`);
}

const env = join(root, '.env');
if (!existsSync(env)) {
  const example = readFileSync(join(root, '.env.example'), 'utf8');
  writeFileSync(env, example.replace('JWT_SECRET=', `JWT_SECRET=${randomBytes(32).toString('hex')}`));
}
console.log(`Development database ready on 127.0.0.1:${port}`);
