import { Router } from 'express';
import { countSchema, movementListSchema, wastageSchema } from '../logic/schemas.js';
import { validate } from '../middleware/validate.js';
import * as stocks from '../services/stock.service.js';

// The owner PIN popup shows what will change, so the service checks the permission.
export const stock = Router();

stock.get('/stock/batches', async (req, res) => res.json(await stocks.listBatches()));
stock.get('/stock/movements', async (req, res) => {
  res.json(await stocks.listMovements(req.user, movementListSchema.parse(req.query)));
});
stock.get('/stock/wastage', async (req, res) => res.json(await stocks.listWastage(req.user)));
stock.post('/stock/wastage', validate(wastageSchema), async (req, res) => {
  await stocks.recordWastage(req);
  res.sendStatus(204);
});
stock.post('/stock/count', validate(countSchema), async (req, res) => res.json(await stocks.saveCount(req)));
