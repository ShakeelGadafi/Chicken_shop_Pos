import { amount, cents, grams, quantity } from '@/lib/money';
import { formatDate, formatTime } from '@/lib/utils';

export const DENOMINATIONS = [5000, 2000, 1000, 500, 100, 50, 20, 10, 5, 2, 1];

const kg = (text) => quantity(grams(text), 'KG');
/** "Rs. 50 short" is easier to read than "-50.00" */
export const difference = (value) => (value ? `${amount(Math.abs(value))} ${value < 0 ? 'short' : 'extra'}` : 'None');

/** The weighed chickens of a day report. Reports from before chicken with skin was weighed have one, without a name. */
export const chickensOf = (report) => report.chickens ?? (report.chicken ? [{ name: 'Chicken', ...report.chicken }] : []);

/** The day report as groups of [label, value, strong], for the screen and for paper. */
export const reportGroups = (r) => {
  const d = r.drawer;
  const rs = (text) => amount(cents(text));
  const minus = (text) => (cents(text) ? `-${rs(text)}` : rs(text));
  return [
    [
      'Sales',
      [
        ['Cash', rs(r.sales.cash)],
        // Reports from before cheques were taken do not have it.
        ...(r.sales.cheque ? [['Cheque', rs(r.sales.cheque)]] : []),
        ['Card', rs(r.sales.card)],
        ['Credit', rs(r.sales.credit)],
        [`Total, ${r.bills} ${r.bills === 1 ? 'bill' : 'bills'}`, rs(r.sales.total), true],
        ['Discounts given', rs(r.discount)],
        [`Cancelled (${r.cancelledBills})`, rs(r.cancelledTotal)],
      ],
    ],
    [
      'Credit customers',
      [
        ['New credit', rs(r.creditGiven)],
        ['Payments received', rs(r.customerPayments)],
      ],
    ],
    [
      'Cash drawer',
      [
        ['Opening cash', rs(d.opening)],
        ['Cash sales', rs(d.cashBills)],
        ['Paid now on credit bills', rs(d.paidNow)],
        ['Customer payments', rs(d.customerPayments)],
        // Only on a day when the owner gave or took cash.
        ...(cents(d.ownerIn ?? '0') ? [['Owner gave cash', rs(d.ownerIn)]] : []),
        ['Cash in', rs(d.cashIn)],
        ...(cents(d.ownerOut ?? '0') ? [['Owner took cash', minus(d.ownerOut)]] : []),
        ['Cash out', minus(d.cashOut)],
        ['Paid to suppliers', minus(d.supplierPayments)],
        ['Expected', rs(d.expected), true],
        ['Counted', rs(r.counted), true],
        ['Difference', difference(cents(r.difference)), true],
        ...(r.differenceReason ? [[`Reason: ${r.differenceReason}`, '']] : []),
        ['Left in drawer', rs(r.cashLeft)],
        ['Taken out', rs(r.taken)],
      ],
    ],
    ...chickensOf(r).map((c) => [
      c.name,
      [
        ['Sold', kg(c.sold)],
        ['Left on the scale', kg(c.weighed)],
        [`Wastage${c.lossPct ? ` (${c.lossPct}%)` : ''}`, kg(c.loss), true],
      ],
    ]),
    [
      'Day',
      [
        ['Opened', `${formatDate(r.openedAt)} ${formatTime(r.openedAt)}`],
        ['Opened by', r.openedBy],
        ['Closed', `${formatDate(r.closedAt)} ${formatTime(r.closedAt)}`],
        ['Closed by', r.closedBy],
      ],
    ],
  ];
};

/** Typed figures are kept in the tab for this day, so serving a customer half way does not lose them. */
export const readDraft = (key, dayId) => {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key));
    return saved?.dayId === dayId ? saved.values : null;
  } catch {
    return null;
  }
};
export const keepDraft = (key, dayId, values) =>
  values ? sessionStorage.setItem(key, JSON.stringify({ dayId, values })) : sessionStorage.removeItem(key);

/** Enter goes to the next box instead of saving half a count. */
export const enterMovesOn = (event) => {
  if (event.key !== 'Enter' || event.target.tagName !== 'INPUT') return;
  event.preventDefault();
  const boxes = [...event.currentTarget.querySelectorAll('input:not(:disabled), button[type=submit]:not(:disabled)')];
  boxes[boxes.indexOf(event.target) + 1]?.focus();
};
