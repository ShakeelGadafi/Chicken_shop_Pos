import { execFile } from 'node:child_process';
import { mkdir, readdir, rename, rm, stat } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { promisify } from 'node:util';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { pgEnv, pgTool } from '../config/postgres.js';
import { prisma } from '../config/prisma.js';
import { AppError } from '../middleware/error.js';
import { logActivity } from './activity.service.js';

const run = promisify(execFile);
const KEEP = 30;
const OURS = /^chicken-pos-\d{8}-\d{6}\.dump$/;
// A hosted server has no USB drive; its database host makes the copies.
const available = env.HOST === '127.0.0.1';

const settings = () => prisma.settings.findUniqueOrThrow({ where: { id: 1 } });

export const backupState = async () => {
  const s = await settings();
  return { available, dir: s.backup_dir, lastAt: s.last_backup_at, lastError: s.last_backup_error };
};

/** Makes the folder if the drive is there. */
const openFolder = async (dir) => {
  try {
    await mkdir(dir, { recursive: true });
  } catch {
    throw new Error(`${dir} could not be opened. Is the USB drive plugged in?`);
  }
};

export const setBackupDir = async (dir, actor) => {
  if (dir) {
    if (!isAbsolute(dir)) throw new AppError(400, 'BAD_FOLDER', 'Enter the full folder, like E:\\POS backup.');
    await openFolder(dir).catch((err) => {
      throw new AppError(400, 'BAD_FOLDER', err.message);
    });
  }
  const { backup_dir: old } = await prisma.settings.findUniqueOrThrow({ where: { id: 1 } });
  await prisma.settings.update({ where: { id: 1 }, data: { backup_dir: dir, last_backup_error: null } });
  if (old !== dir) {
    await logActivity({ userId: actor.id, action: 'backup', summary: 'Changed the backup folder', changes: [{ label: 'Backup folder', from: old, to: dir }] });
  }
  return backupState();
};

const copy = async (dir) => {
  await openFolder(dir);
  const stamp = new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Colombo' }).replace(/[-:]/g, '').replace(' ', '-');
  const file = join(dir, `chicken-pos-${stamp}.dump`);
  const part = `${file}.part`;
  try {
    await run(pgTool('pg_dump'), ['-Fc', '--no-password', '-f', part], { env: pgEnv(), timeout: 10 * 60_000, windowsHide: true });
    if (!(await stat(part)).size) throw new Error('The copy came out empty.');
    await rename(part, file);
  } catch (err) {
    await rm(part, { force: true }).catch(() => {});
    throw err;
  }
  // Only now, with a good new copy in place. Other files in the folder are never touched.
  const old = (await readdir(dir)).filter((name) => OURS.test(name)).sort().slice(0, -KEEP);
  for (const name of old) await rm(join(dir, name)).catch((err) => logger.warn('Old backup not deleted', { name, message: err.message }));
};

let running = null;
/** Never throws: a failure is kept in the settings and shown to the owner. */
export const runBackup = () => {
  running ??= (async () => {
    try {
      const { backup_dir: dir } = await settings();
      if (!available || !dir) return;
      let error = null;
      try {
        await copy(dir);
        logger.info('Backup done', { dir });
      } catch (err) {
        error = (err.stderr?.trim() || err.message).slice(0, 300);
        logger.error('Backup failed', { message: error });
      }
      await prisma.settings.update({ where: { id: 1 }, data: { last_backup_error: error, ...(!error && { last_backup_at: new Date() }) } });
    } catch (err) {
      logger.error('Backup failed', { message: err.message });
    }
  })().finally(() => (running = null));
  return running;
};
export const backupNow = async () => {
  if (!(await settings()).backup_dir) throw new AppError(400, 'NO_FOLDER', 'Choose the backup folder first.');
  await runBackup();
  return backupState();
};
