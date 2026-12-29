import { Router } from 'express';
import { backupDirSchema, cashCountSchema, cashMoveSchema, closeDaySchema, reconcileSchema } from '../logic/schemas.js';
import { validate } from '../middleware/validate.js';
import * as backup from '../services/backup.service.js';
import * as dayEnd from '../services/day-end.service.js';
import * as chicken from '../services/reconcile.service.js';

export const closing = Router();

closing.get('/reconcile', async (req, res) => res.json(await chicken.reconcileSheet()));
closing.post('/reconcile', validate(reconcileSchema), async (req, res) => res.json(await chicken.saveReconcile(req)));

closing.get('/cash-moves', async (req, res) => res.json(await dayEnd.listCashMoves(req.till)));
closing.post('/cash-moves', validate(cashMoveSchema), async (req, res) => res.json(await dayEnd.moveCash(req)));

closing.get('/day/end', async (req, res) => res.json(await dayEnd.dayEndState(req.till)));
closing.post('/day/count', validate(cashCountSchema), async (req, res) => {
  await dayEnd.saveCount(req);
  res.json(await dayEnd.dayEndState(req.till));
});
closing.post('/day/close', validate(closeDaySchema), async (req, res) => res.json(await dayEnd.closeDay(req)));
closing.get('/days', async (req, res) => res.json(await dayEnd.listDays(req.user, req.till)));

// For the owner only: see middleware/pages.js.
closing.get('/backup', async (req, res) => res.json(await backup.backupState()));
closing.put('/backup', validate(backupDirSchema), async (req, res) => res.json(await backup.setBackupDir(req.body.dir, req.user)));
closing.post('/backup', async (req, res) => res.json(await backup.backupNow()));
