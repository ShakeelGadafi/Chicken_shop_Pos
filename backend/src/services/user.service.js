import bcrypt from 'bcrypt';
import { prisma } from '../config/prisma.js';
import { changesOf } from '../logic/history.js';
import { PAGES, PERMISSIONS } from '../logic/permissions.js';
import { AppError } from '../middleware/error.js';
import { logActivity, logEdit } from './activity.service.js';

const toUser = (u) => ({
  id: u.id,
  name: u.name,
  role: u.role,
  permissions: u.permissions,
  pages: u.pages,
  discountLimitPct: u.discount_limit_pct,
  isActive: u.is_active,
  lastLoginAt: u.last_login_at,
});

export const listUsers = async () => (await prisma.user.findMany({ orderBy: { id: 'asc' } })).map(toUser);

// Only the owner reaches this service: see middleware/pages.js.
const FIELDS = [
  ['Name', (u) => u.name],
  ['Type', (u) => (u.role === 'OWNER' ? 'Owner' : 'Staff')],
  ['Active', (u) => u.is_active],
  ['Discount limit', (u) => `${u.discount_limit_pct}%`],
  ...Object.entries(PAGES).map(([key, label]) => [`Page: ${label}`, (u) => u.pages.includes(key)]),
  ...Object.entries(PERMISSIONS).map(([key, label]) => [label, (u) => u.permissions.includes(key)]),
];

const toData = async (body) => ({
  name: body.name,
  role: body.role,
  permissions: body.role === 'OWNER' ? Object.keys(PERMISSIONS) : body.permissions,
  pages: body.role === 'OWNER' ? Object.keys(PAGES) : body.pages,
  discount_limit_pct: body.discountLimitPct,
  is_active: body.isActive,
  ...(body.pin && { pin_hash: await bcrypt.hash(body.pin, 10), failed_pins: 0, locked_until: null }),
});

export const createUser = async (body, by) => {
  const data = await toData(body);
  return prisma.$transaction(async (tx) => {
    const user = await tx.user.create({ data });
    const changes = changesOf(FIELDS, null, user).filter((c) => c.to !== 'No');
    await logActivity({ userId: by.actor.id, action: 'user', entityId: user.id, summary: `Added staff ${user.name}`, changes }, tx);
    return toUser(user);
  });
};

export const updateUser = async (id, body, by) => {
  const data = await toData(body);
  return prisma.$transaction(async (tx) => {
    // Locking the owners means two people cannot each remove the other as the last one.
    await tx.$queryRaw`SELECT id FROM "User" WHERE role = 'OWNER' FOR UPDATE`;
    const target = await tx.user.findUnique({ where: { id } });
    if (!target) throw new AppError(404, 'NOT_FOUND', 'This user no longer exists.');

    const user = await tx.user.update({ where: { id }, data });
    if (!(await tx.user.count({ where: { role: 'OWNER', is_active: true } }))) {
      throw new AppError(409, 'LAST_OWNER', 'The shop needs at least one active owner.');
    }
    if (body.pin || !body.isActive) await tx.refreshToken.deleteMany({ where: { user_id: id } });
    // The PIN itself is never written down.
    const changes = [...changesOf(FIELDS, target, user), ...(body.pin ? [{ label: 'PIN', from: '', to: 'New PIN set' }] : [])];
    await logEdit(by, { action: 'user', entityId: id, summary: `Changed staff ${user.name}`, changes }, tx);
    return toUser(user);
  });
};
