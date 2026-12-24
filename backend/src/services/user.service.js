import bcrypt from 'bcrypt';
import { prisma } from '../config/prisma.js';
import { PERMISSIONS } from '../logic/permissions.js';
import { AppError } from '../middleware/error.js';
import { logActivity } from './activity.service.js';

const toUser = (u) => ({
  id: u.id,
  name: u.name,
  role: u.role,
  permissions: u.permissions,
  discountLimitPct: u.discount_limit_pct,
  isActive: u.is_active,
  lastLoginAt: u.last_login_at,
});

export const listUsers = async () => (await prisma.user.findMany({ orderBy: { id: 'asc' } })).map(toUser);

/** Someone who may edit users must not be able to make themselves an owner. The owner's PIN lifts this. */
const checkReach = ({ actor, allowedBy }, body, target) => {
  if (actor.role === 'OWNER' || allowedBy) return;
  const extra = body.permissions.some((p) => !actor.permissions.includes(p) && !target?.permissions.includes(p));
  if (body.role === 'OWNER' || target?.role === 'OWNER' || extra) {
    throw new AppError(403, 'OWNER_ONLY', 'Only the owner can edit an owner or give a permission you do not have.');
  }
};

const toData = async (body) => ({
  name: body.name,
  role: body.role,
  permissions: body.role === 'OWNER' ? Object.keys(PERMISSIONS) : body.permissions,
  discount_limit_pct: body.discountLimitPct,
  is_active: body.isActive,
  ...(body.pin && { pin_hash: await bcrypt.hash(body.pin, 10), failed_pins: 0, locked_until: null }),
});

export const createUser = async (body, by) => {
  checkReach(by, body);
  const user = await prisma.user.create({ data: await toData(body) });
  await logActivity({ userId: by.actor.id, action: 'user', summary: `Added user ${user.name}`, allowedBy: by.allowedBy });
  return toUser(user);
};

export const updateUser = async (id, body, by) => {
  const data = await toData(body);
  return prisma.$transaction(async (tx) => {
    // Locking the owners means two people cannot each remove the other as the last one.
    await tx.$queryRaw`SELECT id FROM "User" WHERE role = 'OWNER' FOR UPDATE`;
    const target = await tx.user.findUnique({ where: { id } });
    if (!target) throw new AppError(404, 'NOT_FOUND', 'This user no longer exists.');
    checkReach(by, body, target);

    const user = await tx.user.update({ where: { id }, data });
    if (!(await tx.user.count({ where: { role: 'OWNER', is_active: true } }))) {
      throw new AppError(409, 'LAST_OWNER', 'The shop needs at least one active owner.');
    }
    if (body.pin || !body.isActive) await tx.refreshToken.deleteMany({ where: { user_id: id } });
    await logActivity(
      {
        userId: by.actor.id,
        action: 'user',
        summary: `Changed user ${user.name}${body.pin ? ', with a new PIN' : ''}`,
        allowedBy: by.allowedBy,
      },
      tx,
    );
    return toUser(user);
  });
};
