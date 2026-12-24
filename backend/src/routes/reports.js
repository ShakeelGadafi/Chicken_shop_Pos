import { Router } from 'express';
import { reportRangeSchema } from '../logic/schemas.js';
import { AppError } from '../middleware/error.js';
import { canSeeCost } from '../services/item.service.js';
import { report } from '../services/report.service.js';

export const reports = Router();

reports.get('/reports', async (req, res) => {
  if (!canSeeCost(req.user)) throw new AppError(403, 'NOT_ALLOWED', 'You are not allowed to see reports. Ask the owner.');
  res.json(await report(reportRangeSchema.parse(req.query)));
});
