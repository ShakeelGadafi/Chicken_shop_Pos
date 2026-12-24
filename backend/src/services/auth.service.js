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

/** The owner PIN: finds which of these users it belongs to. A wrong PIN counts against all of them. */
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

/** For the login screen. It never says who works here. */
export const shopName = async () => {
  const settings = await prisma.settings.findUnique({ where: { id: 1 }, select: { shop_name: true } });
  return settings?.shop_name ?? 'Shop';
};

// The times of wrong PINs on the login screen, for all computers together: a wrong PIN does not say whose it was.
// A right PIN does not clear them, or someone could guess forever by logging in between guesses.
// shortcut: kept in memory, like the owner PIN approvals; move to a table before running two processes.
let wrongLogins = [];

/** The PIN alone says who it is, so no two people have the same one (see user.service.js). */
const findByPin = async (pin) => {
  const now = Date.now();
  wrongLogins = wrongLogins.filter((t) => t.at > now - LOCK_MINUTES * 60_000);
  if (wrongLogins.length >= MAX_TRIES) {
    const wait = Math.ceil((wrongLogins[0].at + LOCK_MINUTES * 60_000 - now) / 60_000);
    throw new AppError(423, 'PIN_LOCKED', `Too many wrong PINs. Try again in ${wait} min.`);
  }
  // Counted before it is checked, so many tries sent at once are counted too.
  const attempt = { at: now };
  wrongLogins.push(attempt);
  const users = await prisma.user.findMany({ where: { is_active: true } });
  const right = await Promise.all(users.map((u) => bcrypt.compare(pin, u.pin_hash)));
  const user = users[right.indexOf(true)];
  if (user) {
    wrongLogins = wrongLogins.filter((t) => t !== attempt);
    return user;
  }
  const left = Math.max(0, MAX_TRIES - wrongLogins.length);
  throw new AppError(401, 'WRONG_PIN', `Wrong PIN. ${left} ${left === 1 ? 'try' : 'tries'} left.`);
};

export const login = async (pin) => {
  const user = await findByPin(pin);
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
