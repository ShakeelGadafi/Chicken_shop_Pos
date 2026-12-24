import { logger } from '../config/logger.js';
import { logActivity } from '../services/activity.service.js';
import { useOverride } from '../services/override.service.js';
import { AppError } from './error.js';

/** Lets the request through if the user may do this, or if the owner allowed it once with their PIN. */
export const requirePermission = (action, summary) => async (req, res, next) => {
  if (req.user.role === 'OWNER' || req.user.permissions.includes(action)) return next();

  const ownerId = useOverride(req.get('X-Override-Token'), { action, userId: req.user.id });
  if (!ownerId) throw new AppError(403, 'NEEDS_OWNER_PIN', 'This needs the owner PIN.', { action, summary });

  await logActivity({ userId: req.user.id, action: 'owner_pin', summary, details: { permission: action }, allowedBy: ownerId });
  logger.info('Owner override', { action, userId: req.user.id, ownerId, requestId: req.id });
  next();
};
