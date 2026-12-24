import { createHash, randomBytes } from 'node:crypto';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { prisma } from '../config/prisma.js';
import { PAGES } from '../logic/permissions.js';
import { AppError } from '../middleware/error.js';
import { logActivity } from './activity.service.js';

const MAX_TRIES = 5;
const LOCK_MINUTES = 5;
const REFRESH_HOURS = 16; // one long shop day

const hash = (token) => createHash('sha256').update(token).digest('hex');
const isLocked = (user) => user.locked_until > new Date();

const publicUser = (u) => ({
  id: u.id,
  name: u.name,
  role: u.role,
  permissions: u.permissions,
  pages: u.role === 'OWNER' ? Object.keys(PAGES) : u.pages,
  discountLimitPct: u.discount_limit_pct,
});

/** Finds which of these users the PIN belongs to. A wrong PIN counts against all of them. */
export const checkPin = async (users, pin) => {
  const open = users.filter((u) => !isLocked(u));
  if (!open.length) {
    const wait = Math.ceil((Math.min(...users.map((u) => u.locked_until)) - Date.now()) / 60_000);
    throw new AppError(423, 'PIN_LOCKED', `Too many wrong PINs. Try again in ${wait} min.`);
  }

  for (const user of open) {
    if (await bcrypt.compare(pin, user.pin_hash)) {
      await prisma.user.update({ where: { id: user.id }, data: { failed_pins: 0, locked_until: null } });
      return user;
    }
  }

  let left = 0;
  for (const { id } of open) {
    const { failed_pins } = await prisma.user.update({ where: { id }, data: { failed_pins: { increment: 1 } } });
    left = Math.max(left, MAX_TRIES - failed_pins);
    if (failed_pins >= MAX_TRIES) {
      const locked_until = new Date(Date.now() + LOCK_MINUTES * 60_000);
      await prisma.user.update({ where: { id }, data: { failed_pins: 0, locked_until } });
    }
  }
  if (left <= 0) throw new AppError(423, 'PIN_LOCKED', `Too many wrong PINs. Try again in ${LOCK_MINUTES} min.`);
  throw new AppError(401, 'WRONG_PIN', `Wrong PIN. ${left} ${left === 1 ? 'try' : 'tries'} left.`);
};

const accessToken = (user) => jwt.sign({}, env.JWT_SECRET, { subject: String(user.id), expiresIn: '15m' });

export const readAccessToken = (token) => {
  try {
    return Number(jwt.verify(token ?? '', env.JWT_SECRET, { algorithms: ['HS256'] }).sub);
  } catch {
    return null;
  }
};

export const loginTiles = async () => {
  const [settings, users] = await Promise.all([
    prisma.settings.findUnique({ where: { id: 1 }, select: { shop_name: true } }),
    prisma.user.findMany({
      where: { is_active: true },
      select: { id: true, name: true, role: true },
      orderBy: { id: 'asc' },
    }),
  ]);
  return { shopName: settings?.shop_name ?? 'Shop', users };
};

export const login = async ({ userId, pin }) => {
  const found = await prisma.user.findFirst({ where: { id: userId, is_active: true } });
  if (!found) throw new AppError(401, 'UNKNOWN_USER', 'This user can no longer log in.');
  const user = await checkPin([found], pin);
  await prisma.user.update({ where: { id: user.id }, data: { last_login_at: new Date() } });
  await logActivity({ userId: user.id, action: 'login', summary: 'Logged in' });

  await prisma.refreshToken.deleteMany({ where: { expires_at: { lt: new Date() } } });
  const refreshToken = randomBytes(32).toString('hex');
  await prisma.refreshToken.create({
    data: {
      token_hash: hash(refreshToken),
      user_id: user.id,
      expires_at: new Date(Date.now() + REFRESH_HOURS * 3_600_000),
    },
  });
  return { token: accessToken(user), refreshToken, user: publicUser(user) };
};

export const refresh = async (refreshToken) => {
  const row = await prisma.refreshToken.findUnique({
    where: { token_hash: hash(refreshToken) },
    include: { user: true },
  });
  if (!row || row.expires_at < new Date() || !row.user.is_active) {
    throw new AppError(401, 'LOGIN_NEEDED', 'Log in again.');
  }
  return { token: accessToken(row.user), user: publicUser(row.user) };
};

export const logout = (refreshToken) =>
  prisma.refreshToken.deleteMany({ where: { token_hash: hash(refreshToken) } });
