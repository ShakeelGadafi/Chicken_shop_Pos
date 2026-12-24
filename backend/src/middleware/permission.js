import { logger } from '../config/logger.js';
import { prisma } from '../config/prisma.js';
import { logActivity } from '../services/activity.service.js';
import { useOverride } from '../services/override.service.js';
import { AppError } from './error.js';

/**
 * Checks everything one request needs: [{ action, summary, overLimit }].
 * `overLimit` means having the permission is not enough, e.g. a discount above the user's own limit.
 * Returns the id of the owner who allowed it with their PIN, or null if no PIN was needed.
 */
export const authorize = async (req, needs, db = prisma) => {
  if (req.user.role === 'OWNER') return null;
  const missing = needs.filter((n) => n.overLimit || !req.user.permissions.includes(n.action));
  if (!missing.length) return null;

  const actions = [...new Set(missing.map((n) => n.action))];
  const summary = missing.map((n) => n.summary).join('. ');
  const ownerId = useOverride(req.get('X-Override-Token'), { actions, userId: req.user.id });
  if (!ownerId) throw new AppError(403, 'NEEDS_OWNER_PIN', 'This needs the owner PIN.', { actions, summary });

  await logActivity({ userId: req.user.id, action: 'owner_pin', summary, details: { actions }, allowedBy: ownerId }, db);
  logger.info('Owner override', { actions, userId: req.user.id, ownerId, requestId: req.id });
  return ownerId;
};

/** For routes where the permission does not depend on what was sent. */
export const requirePermission = (action, summary) => async (req, res, next) => {
  req.allowedBy = await authorize(req, [{ action, summary }]);
  next();
};
