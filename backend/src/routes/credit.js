import { Router } from 'express';
import {
  cancelPaymentSchema,
  customerPaymentSchema,
  editBalanceSchema,
  openingBalanceSchema,
  partyTypeSchema,
  returnChequeSchema,
} from '../logic/schemas.js';
import { AppError } from '../middleware/error.js';
import { checkId, validate } from '../middleware/validate.js';
import * as cheques from '../services/cheque.service.js';
import * as payments from '../services/customer-payment.service.js';
import * as balances from '../services/opening-balance.service.js';

export const credit = Router();
credit.param('id', checkId);

credit.get('/customers/:id/statement', async (req, res) => res.json(await payments.statement(Number(req.params.id), req.till)));
credit.get('/customer-payments', async (req, res) => res.json(await payments.listPayments(req.till)));
credit.post('/customer-payments', validate(customerPaymentSchema), async (req, res) => res.json(await payments.takePayment(req)));
credit.post('/customer-payments/:id/cancel', validate(cancelPaymentSchema), async (req, res) => {
  await payments.cancelPayment(req, Number(req.params.id));
  res.sendStatus(204);
});

credit.get('/cheques', async (req, res) => res.json(await cheques.listCheques(req.till)));
credit.post('/cheques/:id/bank', async (req, res) => res.json(await cheques.bankCheque(req, Number(req.params.id))));
credit.post('/cheques/:id/pass', async (req, res) => res.json(await cheques.passCheque(req, Number(req.params.id))));
credit.post('/cheques/:id/return', validate(returnChequeSchema), async (req, res) => {
  res.json(await cheques.returnCheque(req, Number(req.params.id)));
});
credit.post('/cheques/:id/undo', async (req, res) => res.json(await cheques.undoCheque(req, Number(req.params.id))));

const editsParties = (req, res, next) => {
  if (req.user.role !== 'OWNER' && !req.user.permissions.includes('master.parties')) {
    throw new AppError(403, 'NOT_ALLOWED', 'Only people who can edit customers and suppliers can use old debts. Ask the owner.');
  }
  next();
};
const by = (req) => ({ actor: req.user, allowedBy: null, till: req.till });
const type = (req) => partyTypeSchema.parse(req.params.type);

credit.use('/opening-balances', editsParties);
credit.get('/opening-balances', async (req, res) => res.json(await balances.listBalances(req.till)));
credit.post('/opening-balances', validate(openingBalanceSchema), async (req, res) => {
  res.status(201).json(await balances.addBalance(req.body, by(req)));
});
credit.put('/opening-balances/:type/:id', validate(editBalanceSchema), async (req, res) => {
  res.json(await balances.editBalance(type(req), Number(req.params.id), req.body, by(req)));
});
credit.delete('/opening-balances/:type/:id', async (req, res) => {
  await balances.deleteBalance(type(req), Number(req.params.id), by(req));
  res.sendStatus(204);
});
