import { Router } from 'express';
import { holdSchema, paySchema, reasonSchema } from '../logic/schemas.js';
import { checkId, validate } from '../middleware/validate.js';
import * as bills from '../services/bill.service.js';

// Permissions here depend on the bill itself (discount size, credit limit), so the service checks them.
export const billing = Router();
billing.param('id', checkId);

billing.get('/bills', async (req, res) => res.json(await bills.list(req.query.view ?? 'today', req.till)));
billing.post('/bills/pay', validate(paySchema), async (req, res) => res.json(await bills.pay(req)));
billing.post('/bills/hold', validate(holdSchema), async (req, res) => res.json(await bills.hold(req)));
billing.post('/bills/:id/discard', validate(reasonSchema), async (req, res) => {
  await bills.discard(req, Number(req.params.id));
  res.sendStatus(204);
});
billing.post('/bills/:id/cancel', validate(reasonSchema), async (req, res) => {
  res.json(await bills.cancel(req, Number(req.params.id)));
});
