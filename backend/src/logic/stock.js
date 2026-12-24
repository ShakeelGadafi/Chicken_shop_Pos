import { Prisma } from '@prisma/client';

const { Decimal } = Prisma;

/** Cutting loss is not here: only the day-end reconcile records it. */
export const WASTAGE_REASONS = ['Spoiled', 'Expired', 'Damaged', 'Other'];

/** Takes from the batches in the order given. What they cannot cover comes from stock without a date (batchId null). */
export const takeFrom = (batches, qty) => {
  let left = new Decimal(qty);
  const parts = [];
  for (const b of batches) {
    const take = Decimal.min(left, b.qty_left);
    if (take.gt(0)) parts.push({ batchId: b.id, qty: take });
    left = left.sub(take);
  }
  return left.gt(0) ? [...parts, { batchId: null, qty: left }] : parts;
};

const UNITS = { KG: ' kg', EACH: '', PACK: ' pack', BOTTLE: ' bottle' };
/** For messages and the activity log: "1.250 kg", "3 packs" */
export const quantityText = (qty, unit) => {
  const value = new Decimal(qty);
  if (unit === 'KG') return `${value.toFixed(3)} kg`;
  return `${value}${UNITS[unit]}${UNITS[unit] && !value.equals(1) ? 's' : ''}`;
};
