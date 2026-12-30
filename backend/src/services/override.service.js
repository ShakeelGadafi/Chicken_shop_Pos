import { randomUUID } from 'node:crypto';
import { prisma } from '../config/prisma.js';
import { checkPin } from './auth.service.js';

// shortcut: kept in memory, so only one backend process may run; move to a table before running two.
const pending = new Map();

// One try at a time: many sent at once would all be checked before the first wrong one is counted.
// shortcut: in memory like `pending`, so it has the same limit of one backend process.
let lastTry = Promise.resolve();
const findOwner = (pin) => {
  const thisTry = lastTry.then(async () => {
    const owners = await prisma.user.findMany({ where: { role: 'OWNER', is_active: true } });
    return checkPin(owners, pin);
  });
  lastTry = thisTry.catch(() => {});
  return thisTry;
};

export const createOverride = async ({ actions, pin, userId }) => {
  const owner = await findOwner(pin);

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
