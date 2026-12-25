import { existsSync } from 'node:fs';
import { z } from 'zod';

if (existsSync('.env')) process.loadEnvFile('.env');

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    DATABASE_URL: z.string().min(1),
    JWT_SECRET: z.string().min(32),
    PORT: z.coerce.number().default(4000),
    // 127.0.0.1 means this PC only (shop PC, development). Render, which sets RENDER, reaches the app only on 0.0.0.0.
    HOST: z.enum(['127.0.0.1', '0.0.0.0']).default(process.env.RENDER ? '0.0.0.0' : '127.0.0.1'),
    // A second, small server that phones in the shop's network can reach. It has only the page that sends a photo. 0 or empty: off.
    PHONE_PORT: z.coerce.number().int().min(0).max(65535).default(0),
    FRONTEND_DIST: z.string().default(''),
    CORS_ORIGIN: z.url(),
    // Photos of items and bills. Without these the shop works, but no photo can be saved.
    R2_ACCOUNT_ID: z.string().default(''),
    R2_ACCESS_KEY_ID: z.string().default(''),
    R2_SECRET_ACCESS_KEY: z.string().default(''),
    R2_BUCKET: z.string().default(''),
    R2_FOLDER: z.string().regex(/^[\w-]*$/).default(''),
    R2_ENDPOINT: z.string().default(''), // only for the tests
    // Reads the photo of a supplier's bill. Empty: bills are typed in.
    ANTHROPIC_API_KEY: z.string().default(''),
    SHOP_PASSWORD: z.string().default(''),
  })
  // A 4-digit PIN alone cannot face the internet.
  .refine((e) => e.HOST === '127.0.0.1' || e.SHOP_PASSWORD.length >= 12, {
    path: ['SHOP_PASSWORD'],
    message: 'Set a SHOP_PASSWORD of at least 12 characters when hosted',
  });

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error('The backend settings (.env) are wrong:\n' + z.prettifyError(parsed.error));
  process.exit(1);
}
export const env = parsed.data;
