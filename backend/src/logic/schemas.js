import { z } from 'zod';
import { DENOMINATIONS } from './cash.js';
import { AREAS, RECORDS } from './history.js';
import { PAGES, PERMISSIONS } from './permissions.js';
import { WASTAGE_REASONS } from './stock.js';

const pin = z.string().regex(/^\d{4}$/, 'The PIN is 4 digits');
const id = z.int32().positive(); // a larger number does not fit in the database
const text = (label, max = 120) => z.string().trim().min(1, `Enter the ${label}`).max(max, `The ${label} is too long`);
const optionalText = (max = 200) => z.string().trim().max(max, `Keep it under ${max} letters`).default('');
const reason = text('reason', 200);

// Money and weights travel as strings so they never become floats.
export const money = z
  .string()
  .trim()
  .regex(/^\d{1,9}(\.\d{1,2})?$/, 'Enter an amount like 5000 or 5000.50');
const price = money.refine((v) => Number(v) > 0, 'The price must be more than zero');
const quantity = z
  .string()
  .trim()
  .regex(/^\d{1,6}(\.\d{1,3})?$/, 'Enter a quantity like 2 or 1.250');
const soldQuantity = quantity.refine((v) => Number(v) > 0, 'The quantity must be more than zero');
const percent = z
  .string()
  .trim()
  .regex(/^\d{1,3}(\.\d{1,2})?$/, 'Enter a percentage like 10')
  .refine((v) => Number(v) <= 100, 'A percentage cannot be more than 100');
const creditDays = z.number().int().min(0, 'Credit days cannot be negative').max(365, 'Credit days can be up to 365');
const permissionKey = z.enum(Object.keys(PERMISSIONS));

export const loginSchema = z.object({ pin });
export const unlockSchema = z.object({ password: z.string().min(1).max(200) });
export const refreshSchema = z.object({ refreshToken: z.string().min(1).max(200) });
export const overrideSchema = z.object({ actions: z.array(permissionKey).min(1).max(5), pin });
export const openDaySchema = z.object({ openingCash: money });
export const reasonSchema = z.object({ reason });

export const itemSchema = z
  .object({
    name: text('item name'),
    categoryId: id,
    unit: z.enum(['KG', 'EACH', 'PACK', 'BOTTLE']),
    sellPrice: price,
    costPrice: money.optional(),
    barcode: z
      .string()
      .trim()
      .max(50, 'The barcode is too long')
      .transform((v) => v || null),
    // Left empty: the next number is given.
    code: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9-]{0,10}$/, 'A product code can have up to 10 letters and numbers')
      .default('')
      .transform((v) => v.toUpperCase() || null),
    brand: optionalText(60),
    supplierId: id.nullable().default(null),
    cartonQty: z.number().int('Enter a whole number for the carton').min(1).max(10_000).nullable().default(null),
    printedPrice: price.nullable().default(null),
    lowStockLevel: quantity,
    chickenPart: z.boolean(),
    trackExpiry: z.boolean(),
    isActive: z.boolean(),
  })
  .refine((i) => !i.chickenPart || i.unit === 'KG', 'A chicken part must be sold by kg')
  .refine((i) => !i.printedPrice || Number(i.sellPrice) <= Number(i.printedPrice), 'The selling price cannot be more than the price printed on the pack');

export const pricesSchema = z.object({
  prices: z.array(z.object({ id, price })).max(1000),
});
export const categorySchema = z.object({ name: text('category name', 40) });

export const supplierSchema = z.object({
  name: text('supplier name'),
  phone: optionalText(40),
  address: optionalText(),
  creditDays,
  supplies: optionalText(),
  isActive: z.boolean(),
});
export const customerSchema = z.object({
  name: text('customer name'),
  phone: optionalText(40),
  address: optionalText(),
  creditLimit: money,
  creditDays,
  canBuyOnCredit: z.boolean(),
});

const userFields = {
  name: text('name', 60),
  role: z.enum(['OWNER', 'CASHIER']),
  permissions: z.array(permissionKey),
  pages: z.array(z.enum(Object.keys(PAGES))),
  discountLimitPct: percent,
  isActive: z.boolean(),
};
const opensSomething = [
  (u) => u.role === 'OWNER' || u.pages.length || u.permissions.includes('reports.view'),
  'Choose at least one page',
];
export const newUserSchema = z.object({ ...userFields, pin }).refine(...opensSomething);
export const userSchema = z.object({ ...userFields, pin: pin.optional() }).refine(...opensSomething);

export const settingsSchema = z
  .object({
    shopName: text('shop name'),
    address: optionalText(),
    phone: optionalText(40),
    receiptFooter: optionalText(),
    printAfterSale: z.boolean(),
    wholeChickenItemId: id.nullable(),
    normalLossPct: percent,
    lossWarnPoints: percent,
    lossPinPoints: percent,
    cashDiffLimit: money,
  })
  .refine((s) => Number(s.lossPinPoints) >= Number(s.lossWarnPoints), 'The owner PIN level cannot be below the warning level');

const date = (label) => z.iso.date(`Enter the ${label}`);
const bill = {
  heldId: id.nullish(),
  customerId: id.nullish(),
  discount: money,
  // `price` is sent only when the cashier changed it; otherwise the item's own price is used.
  lines: z
    .array(z.object({ itemId: id, qty: soldQuantity, price: price.optional() }))
    .min(1, 'Add an item first')
    .max(200, 'A bill can have up to 200 lines'),
};
export const holdSchema = z.object(bill);
const paidAmount = money.refine((v) => Number(v) > 0, 'Enter the amount');
const card = {
  cardType: z.enum(['VISA', 'MASTER', 'AMEX', 'OTHER'], 'Choose the card type'),
  // Never the full card number.
  cardLast4: z.string('Enter the last 4 numbers of the card').regex(/^\d{4}$/, 'Enter the last 4 numbers of the card'),
};
const chequeFields = {
  chequeNo: text('cheque number', 40),
  chequeBank: text('bank of the cheque', 60),
  chequeDate: date('cheque date'),
  // Empty: the customer's own cheque
  chequeOwner: optionalText(120),
};
export const paySchema = z.object({
  ...bill,
  requestId: z.uuid(),
  expectedTotal: money,
  payment: z.discriminatedUnion('method', [
    z.object({ method: z.literal('CASH'), cashReceived: money }),
    z.object({ method: z.literal('CARD'), ...card }),
    z.object({ method: z.literal('CREDIT'), paidNow: money }),
    z.object({ method: z.literal('CHEQUE'), ...chequeFields }),
    // The parts of one bill. The service checks that they add up to the total.
    z.object({
      method: z.literal('SPLIT'),
      cash: money,
      card: z.object({ amount: paidAmount, ...card }).nullable(),
      cheque: z.object({ amount: paidAmount, ...chequeFields }).nullable(),
      credit: money,
    }),
  ]),
});

const expiryDate = z.iso.date('Enter the expiry date');
// What the screen showed. It may be below zero.
const stockSeen = z.string().regex(/^-?\d{1,9}(\.\d{1,3})?$/, 'Load the page again');
export const wastageSchema = z
  .object({
    itemId: id,
    qty: soldQuantity,
    stockQty: stockSeen,
    // Left out: take what expires first. null: take from stock without a date.
    expiryDate: expiryDate.nullable().optional(),
    reason: z.enum(WASTAGE_REASONS, 'Choose a reason'),
    note: optionalText(),
  })
  .refine((w) => w.reason !== 'Other' || w.note, 'Write a note to say what happened');
export const countSchema = z.object({
  reason,
  items: z
    .array(
      z.object({
        itemId: id,
        stockQty: stockSeen,
        counted: quantity,
        dates: z.array(z.object({ expiryDate, qty: soldQuantity })).max(50).optional(),
      }),
    )
    .min(1, 'Count at least one item')
    .max(1000)
    .refine((items) => new Set(items.map((i) => i.itemId)).size === items.length, 'An item is on the count twice'),
});

export const orderSchema = z.object({
  supplierId: id,
  expectedDate: date('expected date').nullable(),
  send: z.boolean(),
  lines: z
    .array(z.object({ itemId: id, qty: soldQuantity, cost: price }))
    .min(1, 'Add an item first')
    .max(200)
    .refine((lines) => new Set(lines.map((l) => l.itemId)).size === lines.length, 'An item is on the order twice'),
});
const ourChequeFields = z.object({ chequeNo: text('cheque number', 40), chequeBank: text('bank of the cheque', 60), chequeDate: date('cheque date') });
export const deliverySchema = z.object({
  requestId: z.uuid(),
  supplierId: id,
  poId: id.nullable(),
  invoiceNo: optionalText(60),
  receivedDate: date('purchase date'),
  // The whole delivery is paid while the driver waits: cash from the drawer, bank, or our cheque. Null is pay later.
  payNow: z.enum(['CASH', 'BANK', 'CHEQUE']).nullable().default(null),
  cheque: ourChequeFields.nullish(),
  // How long this purchase may wait. Left out: as long as the supplier usually gives.
  creditDays: creditDays.optional(),
  // An item may be here twice, once for each expiry date or batch.
  lines: z
    // `total` is what was paid, sent for cartons, whose price may not divide into whole cents.
    .array(z.object({ itemId: id, qty: soldQuantity, cost: price, total: price.optional(), sellPrice: price.optional(), expiryDate: expiryDate.nullable(), batchNo: optionalText(40) }))
    .min(1, 'Add an item first')
    .max(200),
}).refine((d) => (d.payNow === 'CHEQUE') === Boolean(d.cheque), 'Enter the details of the cheque');
export const supplierPaymentSchema = z
  .object({
    requestId: z.uuid(),
    supplierId: id,
    amount: money.refine((v) => Number(v) > 0, 'Enter the amount'),
    method: z.enum(['CASH', 'BANK', 'CHEQUE']),
    fromDrawer: z.boolean(),
    chequeNo: optionalText(40),
    chequeBank: optionalText(60),
    chequeDate: date('cheque date').nullable(),
  })
  .refine((p) => p.method !== 'CHEQUE' || (p.chequeNo && p.chequeDate), 'Enter the cheque number and date')
  .refine((p) => p.method === 'CASH' || !p.fromDrawer, 'Only cash can come out of the drawer');
/** One payment in parts. A part that is not used is 0, null or an empty list. */
export const supplierPartsSchema = z
  .object({
    requestId: z.uuid(),
    supplierId: id,
    cash: money,
    fromDrawer: z.boolean(),
    bank: money,
    cheque: ourChequeFields.extend({ amount: money.refine((v) => Number(v) > 0, 'Enter the amount of the cheque') }).nullable(),
    // Cheques of customers, given on
    chequeIds: z.array(id).max(100).refine((ids) => new Set(ids).size === ids.length, 'A cheque is ticked twice'),
  })
  .refine((p) => Number(p.cash) > 0 || Number(p.bank) > 0 || p.cheque || p.chequeIds.length, 'Enter the amount');
// cashMoved: only asked for a drawer payment of an earlier day
export const cancelPaymentSchema = z.object({ reason, cashMoved: z.boolean().optional() });

export const passedSchema = z.object({ passed: z.boolean() });

export const customerPaymentSchema = z
  .object({
    requestId: z.uuid(),
    customerId: id,
    amount: paidAmount,
    method: z.enum(['CASH', 'CARD', 'BANK', 'CHEQUE']),
    intoDrawer: z.boolean(),
    cheque: z.object(chequeFields).nullish(),
    // The debt this is for. It is cleared first, and the oldest ones after it.
    debtId: id.nullish(),
  })
  .refine((p) => (p.method === 'CHEQUE') === Boolean(p.cheque), 'Enter the details of the cheque')
  .refine((p) => p.method === 'CASH' || !p.intoDrawer, 'Only cash can go into the drawer');

export const returnChequeSchema = z.object({ reason, charge: money });

export const partyTypeSchema = z.enum(['customer', 'supplier']);
const balance = { amount: paidAmount, owedFrom: date('date it was owed from'), note: optionalText() };
export const editBalanceSchema = z.object(balance);
export const openingBalanceSchema = z.object({ type: partyTypeSchema, partyId: id, ...balance });

export const reconcileSchema = z.object({ itemId: id, stockQty: stockSeen, weighed: quantity, reason: optionalText() });
export const cashMoveSchema = z
  .object({
    requestId: z.uuid(),
    direction: z.enum(['IN', 'OUT']),
    reason: z.enum(['CHANGE', 'ICE', 'TRANSPORT', 'OWNER', 'OTHER'], 'Choose a reason'),
    amount: paidAmount,
    note: optionalText(),
  })
  .refine((m) => m.reason !== 'OTHER' || m.note, 'Write a note to say what it was for');
/** Counted note by note, or `total` typed as one figure. */
export const cashCountSchema = z
  .object({
    denominations: z.partialRecord(z.enum(DENOMINATIONS.map(String)), z.number().int('Enter whole numbers').min(0).max(100_000)).default({}),
    total: money.optional(),
  })
  .refine((c) => c.total !== undefined || Object.keys(c.denominations).length, 'Enter the cash in the drawer.');
export const closeDaySchema = z.object({ dayId: id, cashLeft: money, reason: optionalText(), weighLater: z.boolean().default(false) });
export const backupDirSchema = z.object({ dir: optionalText() });
export const reportRangeSchema = z
  .object({ from: date('first day'), to: date('last day') })
  .refine((r) => r.from <= r.to, 'The first day must be before the last day')
  .refine((r) => new Date(r.to) - new Date(r.from) <= 366 * 86_400_000, 'Choose one year or less');
// From the address, so every number arrives as text.
export const idText = z.coerce.number().pipe(id);
export const movementListSchema = z.object({ itemId: idText.optional() });
export const activitySchema = z
  .object({
    area: z.enum(Object.keys(AREAS)).optional(),
    userId: idText.optional(),
    from: date('first day').optional(),
    to: date('last day').optional(),
    record: z.enum(Object.keys(RECORDS)).optional(),
    recordId: idText.optional(),
    before: idText.optional(),
  })
  .refine((q) => !q.record === !q.recordId, 'Say which record');
