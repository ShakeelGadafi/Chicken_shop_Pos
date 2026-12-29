import express, { Router } from 'express';
import { cancelPaymentSchema, deliverySchema, orderSchema, passedSchema, reasonSchema, reportRangeSchema, supplierPartsSchema, supplierPaymentSchema } from '../logic/schemas.js';
import { AppError } from '../middleware/error.js';
import { validate } from '../middleware/validate.js';
import { moneyCalendar } from '../services/calendar.service.js';
import { listPartyCheques, payInParts } from '../services/supplier-parts.service.js';
import * as purchases from '../services/purchase.service.js';
import * as bills from '../services/supplier-bill.service.js';

// The owner PIN popup shows the supplier and the amount, so the services check the permissions.
export const buying = Router();

/** These lists show cost prices. */
const seesCosts = (req, res, next) => {
  const allowed = ['stock.grn', 'stock.po', 'money.supplier_payment', 'reports.view'];
  if (req.user.role !== 'OWNER' && !allowed.some((p) => req.user.permissions.includes(p))) {
    throw new AppError(403, 'NOT_ALLOWED', 'You are not allowed to see buying costs. Ask the owner.');
  }
  next();
};

buying.get('/purchase-orders', seesCosts, async (req, res) => res.json(await purchases.listOrders()));
buying.post('/purchase-orders', validate(orderSchema), async (req, res) => {
  res.status(201).json(await purchases.saveOrder(req));
});
buying.put('/purchase-orders/:id', validate(orderSchema), async (req, res) => {
  res.json(await purchases.saveOrder(req, Number(req.params.id)));
});
buying.delete('/purchase-orders/:id', async (req, res) => {
  await purchases.deleteOrder(req, Number(req.params.id));
  res.sendStatus(204);
});

buying.get('/deliveries', seesCosts, async (req, res) => res.json(await purchases.listDeliveries()));
buying.post('/deliveries', validate(deliverySchema), async (req, res) => res.json(await purchases.receive(req)));
// Not under /photos, which is open to anyone: a supplier's bill shows costs.
buying.get('/deliveries/:id/photo', seesCosts, async (req, res) => {
  res.type('jpeg').send(await purchases.readBillPhoto(Number(req.params.id)));
});
buying.put('/deliveries/:id/photo', seesCosts, express.raw({ type: 'image/jpeg', limit: '2mb' }), async (req, res) => {
  await purchases.saveBillPhoto(req, Number(req.params.id));
  res.sendStatus(204);
});
buying.post('/deliveries/:id/cancel', validate(reasonSchema), async (req, res) => {
  res.json(await purchases.cancelDelivery(req, Number(req.params.id)));
});

buying.get('/supplier-bills', seesCosts, async (req, res) => res.json(await bills.listOpenBills()));
buying.get('/supplier-payments', seesCosts, async (req, res) => res.json(await bills.listPayments()));
buying.get('/supplier-payments/party-cheques', seesCosts, async (req, res) => res.json(await listPartyCheques(req.user)));
buying.post('/supplier-payments/parts', validate(supplierPartsSchema), async (req, res) => {
  res.json(await payInParts(req));
});
buying.post('/supplier-payments', validate(supplierPaymentSchema), async (req, res) => res.json(await bills.paySupplier(req)));
buying.post('/supplier-payments/:id/passed', validate(passedSchema), async (req, res) => res.json(await bills.setChequePassed(req, Number(req.params.id))));
buying.get('/money-calendar', seesCosts, async (req, res) => res.json(await moneyCalendar(reportRangeSchema.parse(req.query), req.user)));
buying.post('/supplier-payments/:id/cancel', validate(cancelPaymentSchema), async (req, res) => {
  await bills.cancelPayment(req, Number(req.params.id));
  res.sendStatus(204);
});
