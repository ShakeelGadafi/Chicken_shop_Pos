import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { env } from '../config/env.js';
import { activitySchema, loginSchema, openDaySchema, overrideSchema, refreshSchema, unlockSchema } from '../logic/schemas.js';
import { requireDevice, requireUser } from '../middleware/auth.js';
import { requirePage } from '../middleware/pages.js';
import { validate } from '../middleware/validate.js';
import { listActivity } from '../services/activity.service.js';
import * as auth from '../services/auth.service.js';
import * as days from '../services/day.service.js';
import { unlockDevice } from '../services/device.service.js';
import { homeFigures, listNotifications } from '../services/home.service.js';
import { createOverride } from '../services/override.service.js';
import { billing } from './bills.js';
import { buying } from './buying.js';
import { credit } from './credit.js';
import { closing } from './day-end.js';
import { reports } from './reports.js';
import { setup } from './setup.js';
import { stock } from './stock.js';

const limit = (max, minutes) =>
  rateLimit({
    windowMs: minutes * 60_000,
    limit: max,
    skip: () => env.NODE_ENV === 'test',
    message: { code: 'SLOW_DOWN', message: 'Too many tries. Wait a few minutes.' },
  });

export const api = Router();

api.post('/device/unlock', limit(10, 15), validate(unlockSchema), (req, res) => {
  res.json({ deviceToken: unlockDevice(req.body.password) });
});
api.use(requireDevice);

api.get('/auth/shop', async (req, res) => res.json({ shopName: await auth.shopName() }));
api.post('/auth/login', limit(30, 1), validate(loginSchema), async (req, res) => res.json(await auth.login(req.body.pin)));
api.post('/auth/refresh', validate(refreshSchema), async (req, res) => res.json(await auth.refresh(req.body.refreshToken)));
api.post('/auth/logout', validate(refreshSchema), async (req, res) => {
  await auth.logout(req.body.refreshToken);
  res.sendStatus(204);
});
api.use(requireUser, requirePage);

api.post('/auth/override', limit(30, 1), validate(overrideSchema), async (req, res) => {
  res.json({ overrideToken: await createOverride({ ...req.body, userId: req.user.id }) });
});

api.get('/day/current', async (req, res) => res.json(await days.currentDay(req.till)));
api.post('/day/open', validate(openDaySchema), async (req, res) => {
  res.status(201).json(await days.openDay({ ...req.body, userId: req.user.id, till: req.till }));
});

api.get('/home', async (req, res) => res.json(await homeFigures(req.user, req.till)));
api.get('/notifications', async (req, res) => res.json(await listNotifications(req.user, req.till)));

api.get('/activity', async (req, res) => res.json(await listActivity(activitySchema.parse(req.query))));

api.use(setup);
api.use(billing);
api.use(stock);
api.use(buying);
api.use(credit);
api.use(closing);
api.use(reports);
