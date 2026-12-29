import { logger } from '../config/logger.js';
import { prisma } from '../config/prisma.js';
import { businessDate } from '../logic/dates.js';
import { rs } from '../logic/billing.js';
import { RETAIL, tillLabel } from '../logic/till.js';
import { AppError } from '../middleware/error.js';
import { logActivity } from './activity.service.js';

const toDay = (d) => ({
  id: d.id,
  businessDate: d.business_date.toISOString().slice(0, 10),
  openingCash: d.opening_cash,
  openedBy: d.opener.name,
  openedAt: d.created_at,
});
const include = { opener: { select: { name: true } } };

export const currentDay = async (till = RETAIL) => {
  const backupError = (await prisma.settings.findFirst())?.last_backup_error ?? null;
  const open = await prisma.day.findFirst({ where: { till, status: 'OPEN' }, include });
  if (open) {
    const day = toDay(open);
    return { day, notClosed: day.businessDate < businessDate(), suggestedOpeningCash: null, backupError };
  }
  const last = await prisma.day.findFirst({ where: { till, status: 'CLOSED' }, orderBy: { id: 'desc' } });
  return { day: null, notClosed: false, suggestedOpeningCash: last?.cash_left ?? null, backupError };
};

/** For changes that are also allowed while no day is open. */
export const lockDay = async (tx, till = RETAIL) => {
  // Both tills sell from the same stock, so this one lock is for both of them.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(4100)`;
  return (await tx.$queryRaw`SELECT id, business_date, opening_cash FROM "Day" WHERE status = 'OPEN' AND till = ${till}::"Till" FOR UPDATE`)[0];
};

/**
 * Everything that sells or moves stock takes this lock first. It then happens one at a time, which keeps
 * bill numbers without gaps, and the day cannot be closed in the middle of a sale.
 */
export const lockOpenDay = async (tx, till = RETAIL) => {
  const day = await lockDay(tx, till);
  if (!day) throw new AppError(409, 'DAY_NOT_OPEN', 'Open the day first.');
  return day;
};

export const openDay = async ({ openingCash, userId, till = RETAIL }) => {
  try {
    const day = await prisma.day.create({
      data: { till, business_date: new Date(businessDate()), opening_cash: openingCash, opened_by: userId },
      include,
    });
    await logActivity({ userId, action: 'day_opened', summary: `${tillLabel(till)}Opened ${toDay(day).businessDate} with ${rs(day.opening_cash)} in the drawer` });
    logger.info('Day opened', { dayId: day.id, userId });
    return toDay(day);
  } catch (err) {
    // The "one open day in each till" index decides, so two people pressing at once cannot open two.
    if (err.code === 'P2002') throw new AppError(409, 'DAY_ALREADY_OPEN', 'The day is already open.');
    throw err;
  }
};
