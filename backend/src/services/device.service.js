import { createHash, timingSafeEqual } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { AppError } from '../middleware/error.js';

// The password is part of the key, so changing it locks every computer again.
const key = `device:${env.JWT_SECRET}:${env.SHOP_PASSWORD}`;
const digest = (text) => createHash('sha256').update(text).digest();

export const unlockDevice = (password) => {
  if (!timingSafeEqual(digest(password), digest(env.SHOP_PASSWORD))) {
    throw new AppError(401, 'WRONG_SHOP_PASSWORD', 'That is not the shop password.');
  }
  return jwt.sign({}, key, { expiresIn: '180d' });
};

export const isKnownDevice = (token) => {
  if (!env.SHOP_PASSWORD) return true; // this PC only; env.js requires it when hosted
  try {
    jwt.verify(token ?? '', key, { algorithms: ['HS256'] });
    return true;
  } catch {
    return false;
  }
};
