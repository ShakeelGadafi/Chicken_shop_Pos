import { randomUUID } from 'node:crypto';
import { prisma } from '../config/prisma.js';
import { checkPin } from './auth.service.js';

// shortcut: kept in memory, so only one backend process may run; move to a table before running two.
const pending = new Map();

export const createOverride = async ({ actions, pin, userId }) => {
  const owners = await prisma.user.findMany({ where: { role: 'OWNER', is_active: true } });
  const owner = await checkPin(owners, pin);

  for (const [key, entry] of pending) if (entry.expires < Date.now()) pending.delete(key);
  const token = randomUUID();
  pending.set(token, { actions, userId, ownerId: owner.id, expires: Date.now() + 60_000 });
  return token;
};

/** Uses the token up. Returns the id of the owner who allowed it, or null. */
export const useOverride = (token, { actions, userId }) => {
  const entry = pending.get(token);
  if (!entry || entry.userId !== userId || !actions.every((a) => entry.actions.includes(a))) return null;
  pending.delete(token);
  return entry.expires >= Date.now() ? entry.ownerId : null;
};
