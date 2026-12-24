import { existsSync } from 'node:fs';
import { join } from 'node:path';

/** pg_dump must not be older than the server, so the newest one installed is used. */
export const pgTool = (name) => {
  const dirs = [process.env.PG_BIN, ...['18', '17', '16'].map((v) => `C:/Program Files/PostgreSQL/${v}/bin`)].filter(Boolean);
  const dir = dirs.find((d) => existsSync(join(d, `${name}.exe`)));
  if (!dir) throw new Error(`${name} was not found. Set PG_BIN in .env to PostgreSQL's bin folder.`);
  return join(dir, `${name}.exe`);
};

/** The login goes in the environment, because a command line can be seen by other programs. */
export const pgEnv = (address = process.env.DATABASE_URL) => {
  const url = new URL(address);
  return {
    ...process.env,
    PGHOST: url.hostname,
    PGPORT: url.port || '5432',
    PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password),
    PGDATABASE: url.pathname.slice(1),
  };
};
