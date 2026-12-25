import { grams } from '@/lib/money';
import { formatDate, purchaseNo } from '@/lib/utils';

export const WASTAGE_REASONS = ['Spoiled', 'Expired', 'Damaged', 'Other'];
const EXPIRY_WARN_DAYS = 7;

export const isLow = (i) => grams(i.lowStockLevel) > 0 && grams(i.stockQty) >= 0 && grams(i.stockQty) <= grams(i.lowStockLevel);

const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo' });
/** Days until this date. 0 is today, below zero has expired. */
export const daysLeft = (date) => Math.round((new Date(date) - new Date(today.format(new Date()))) / 86_400_000);

/** [tone, text] for a badge, or null when it is not close */
export const expiryWarning = (date) => {
  const days = daysLeft(date);
  if (days < 0) return ['red', 'Expired'];
  if (days > EXPIRY_WARN_DAYS) return null;
  return ['amber', days === 0 ? 'Expires today' : days === 1 ? 'Expires tomorrow' : `Expires in ${days} days`];
};

/** What is left of each date, soonest first, then what has no date. In thousandths, like all quantities on screen. */
export const stockByDate = (item, batches = []) => {
  const dated = batches.filter((b) => b.itemId === item.id).map((b) => ({ expiryDate: b.expiryDate, qty: grams(b.qty), batchNos: b.batchNos }));
  const undated = grams(item.stockQty) - dated.reduce((sum, b) => sum + b.qty, 0);
  return undated > 0 ? [...dated, { expiryDate: null, qty: undated }] : dated;
};

const TYPES = {
  GRN: 'Bought',
  GRN_CANCEL: 'Purchase cancelled',
  SALE: 'Sold',
  CANCEL: 'Bill cancelled',
  WASTAGE: 'Wastage',
  RECONCILE: 'Chicken weighed',
  ADJUST: 'Stock count',
};
export const movementText = (m) =>
  [TYPES[m.type], m.billNo && `B-${m.billNo}`, m.grnNo && purchaseNo(m.grnNo), m.reason !== TYPES[m.type] && m.reason, m.note].filter(Boolean).join(', ');
export const dateText = (date) => (date ? formatDate(date) : 'No date');
