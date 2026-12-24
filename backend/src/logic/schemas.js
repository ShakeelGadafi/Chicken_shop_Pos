import { z } from 'zod';
import { PERMISSIONS } from './permissions.js';

const pin = z.string().regex(/^\d{4}$/, 'The PIN is 4 digits');

// Money travels as a string so it never becomes a float.
export const money = z
  .string()
  .trim()
  .regex(/^\d{1,10}(\.\d{1,2})?$/, 'Enter an amount like 5000 or 5000.50');

export const loginSchema = z.object({ userId: z.number().int().positive(), pin });
export const unlockSchema = z.object({ password: z.string().min(1).max(200) });
export const refreshSchema = z.object({ refreshToken: z.string().min(1).max(200) });
export const overrideSchema = z.object({ action: z.enum(Object.keys(PERMISSIONS)), pin });
export const openDaySchema = z.object({ openingCash: money });
