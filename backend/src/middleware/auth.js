import { prisma } from '../config/prisma.js';
import { RETAIL, WHOLESALE } from '../logic/till.js';
import { readAccessToken } from '../services/auth.service.js';
import { isKnownDevice } from '../services/device.service.js';
import { AppError } from './error.js';

/** The computer must have entered the shop password once. */
export const requireDevice = (req, res, next) => {
  if (!isKnownDevice(req.get('X-Device-Token'))) {
    throw new AppError(401, 'DEVICE_LOCKED', 'Enter the shop password to use this computer.');
  }
  next();
};

/** Reads the user on every request, so a permission change or switch-off applies at once. */
export const requireUser = async (req, res, next) => {
  const id = readAccessToken(req.get('Authorization')?.replace(/^Bearer /, ''));
  const user = id && (await prisma.user.findUnique({ where: { id } }));
  if (!user?.is_active) throw new AppError(401, 'LOGIN_NEEDED', 'Log in again.');
  req.user = user;
  // Everything about sales, customers and the drawer happens in this till.
  req.till = req.get('X-Till') === WHOLESALE ? WHOLESALE : RETAIL;
  if (req.till === WHOLESALE && user.role !== 'OWNER') throw new AppError(403, 'OWNER_ONLY', 'Only the owner can use wholesale.');
  next();
};
