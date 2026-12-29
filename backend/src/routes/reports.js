import { Router } from 'express';
import { reportRangeSchema } from '../logic/schemas.js';
import { report } from '../services/report.service.js';

export const reports = Router();

// Who may see them: see middleware/pages.js.
reports.get('/reports', async (req, res) => {
  res.json(await report(reportRangeSchema.parse(req.query), req.till));
});
