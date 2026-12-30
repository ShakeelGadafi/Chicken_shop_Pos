import { z } from 'zod';
import { inUnits, todayText } from '@/lib/buying';
import { DENOMINATIONS } from '@/lib/dayEnd';
import { cents, grams, rs } from '@/lib/money';

// What may be typed on each form, checked before anything is sent. The backend checks every save again.

// The page is not allowed to turn text into code, which zod would otherwise try.
z.config({ jitless: true });

const isMoney = (text) => cents(text) !== null && cents(text) >= 0;
const isPrice = (text) => cents(text) > 0;
/** Why this quantity cannot be saved. Nothing when it is right. */
const quantityProblem = (qty, unit, missing) => {
  if (!(qty > 0)) return missing;
  if (unit !== 'KG' && qty % 1000) return 'This item is counted in whole units.';
  if (qty > 999_999_999) return 'That is too much. Check the number.';
};

const text = (message) => z.string().trim().min(1, message);
const money = (message) => z.string().refine(isMoney, message);
const price = (message) => z.string().refine(isPrice, message);
const pastDate = (message) => z.iso.date(message).refine((date) => date <= todayText(), 'The date cannot be in the future.');
const percent = z
  .string()
  .trim()
  .regex(/^\d{1,3}(\.\d{1,2})?$/, 'Enter a percentage like 10.')
  .refine((v) => !(Number(v) > 100), 'It cannot be more than 100.');
const creditDays = (message) =>
  z
    .string()
    .trim()
    .regex(/^\d{1,3}$/, message)
    .refine((v) => !(Number(v) > 365), 'It can be up to 365 days.');

/** Rules that look at more than one box: `wrong(path, message)` */
const rules = (check) => (values, ctx) => check(values, (path, message) => ctx.addIssue({ code: 'custom', path: [path].flat(), message }));

const chequeBoxes = { chequeNo: z.string(), chequeBank: z.string(), chequeDate: z.string(), party: z.string().optional(), chequeOwner: z.string().optional() };
/** `party` is OTHER for the cheque of another person than the customer. */
const checkCheque = (v, wrong) => {
  if (!v.chequeNo.trim()) wrong('chequeNo', 'Enter the cheque number.');
  if (!v.chequeBank.trim()) wrong('chequeBank', 'Enter the bank of the cheque.');
  if (!z.iso.date().safeParse(v.chequeDate).success) wrong('chequeDate', 'Enter the date on the cheque.');
  if (v.party === 'OTHER' && !v.chequeOwner.trim()) wrong('chequeOwner', 'Enter whose cheque it is.');
};

export const unlockForm = z.object({ password: z.string().min(1, 'Enter the shop password.') });
export const openDayForm = z.object({ openingCash: money('Enter the cash in the drawer. If it is empty, enter 0.') });
export const reasonForm = z.object({ reason: text('Enter the reason.') });
export const categoryForm = z.object({ name: text('Enter the category name.') });

export const supplierForm = z.object({
  name: text('Enter the supplier name.'),
  creditDays: creditDays('Enter the number of days to pay, like 30. Use 0 if you pay when the goods come.'),
});
export const customerForm = z.object({
  name: text('Enter the customer name.'),
  creditLimit: money('Enter the credit limit, like 50000.'),
  creditDays: creditDays('Enter the number of days to pay, like 30.'),
});

export const itemForm = z
  .object({
    kind: z.string(),
    name: text('Enter the item name.'),
    code: z.string().trim().regex(/^[A-Za-z0-9-]{0,10}$/, 'Use letters and numbers only.'),
    categoryId: text('Choose the category.'),
    sellPrice: price('Enter the selling price.'),
    costPrice: z.string(),
    lowStockLevel: z.string(),
    cartonQty: z.string(),
    printedPrice: z.string(),
  })
  .superRefine(
    rules((v, wrong) => {
      const filled = (name) => v[name].trim();
      if (v.kind !== 'PART') {
        if (filled('costPrice') && !isMoney(v.costPrice)) wrong('costPrice', 'Check the cost price.');
        if (filled('lowStockLevel') && !(grams(v.lowStockLevel) !== null && grams(v.lowStockLevel) >= 0)) wrong('lowStockLevel', 'Check the low-stock level.');
      }
      if (v.kind === 'GROCERY') {
        if (filled('cartonQty') && !/^[1-9]\d{0,3}$/.test(filled('cartonQty'))) wrong('cartonQty', 'Check how many come in a carton.');
        if (filled('printedPrice') && !isPrice(v.printedPrice)) wrong('printedPrice', 'Check the printed price.');
        else if (cents(v.sellPrice) > cents(v.printedPrice) && filled('printedPrice')) wrong('sellPrice', 'More than the price printed on the pack.');
      }
    }),
  );

export const staffForm = z
  .object({ name: text('Enter the name.'), pin: z.string(), isNew: z.boolean(), opensPage: z.boolean(), givesDiscount: z.boolean(), discountLimitPct: z.string() })
  .superRefine(
    rules((v, wrong) => {
      if (v.pin ? !/^\d{4}$/.test(v.pin) : v.isNew) wrong('pin', 'Enter a 4-digit PIN.');
      const limit = v.givesDiscount && percent.safeParse(v.discountLimitPct).error;
      if (limit) wrong('discountLimitPct', limit.issues[0].message);
      if (!v.opensPage) wrong([], 'Choose at least one page.');
    }),
  );

export const settingsForm = z
  .object({
    shopName: text('Enter the shop name.'),
    normalLossPct: percent,
    lossWarnPoints: percent,
    lossPinPoints: percent,
    cashDiffLimit: money('Enter an amount like 50. Use 0 to always ask for a reason.'),
  })
  .refine((v) => !(Number(v.lossPinPoints) < Number(v.lossWarnPoints)), { path: ['lossPinPoints'], error: 'This cannot be below the warning level.' });

const amount = price('Enter the amount.');
const tooMuch = (owed) => `Only ${rs(owed)} is left to pay.`;
export const customerPaymentForm = z.object({ amount, owed: z.number(), method: z.string(), ...chequeBoxes }).superRefine(
  rules((v, wrong) => {
    if (cents(v.amount) > v.owed) wrong('amount', tooMuch(v.owed));
    if (v.method === 'CHEQUE') checkCheque(v, wrong);
  }),
);
/** One kind of payment, or `split` in cash, bank, our cheque and customers' cheques. `ticked` is the total of the customers' cheques that are ticked. */
export const supplierPaymentForm = z
  .object({ split: z.boolean(), method: z.string(), amount: z.string(), cash: z.string(), bank: z.string(), cheque: z.string(), ticked: z.number(), owed: z.number(), ...chequeBoxes })
  .superRefine(
    rules((v, wrong) => {
      if (v.split || v.method === 'PARTY_CHEQUE') {
        const parts = v.split ? ['cash', 'bank', 'cheque'].filter((name) => v[name]) : [];
        const bad = parts.filter((name) => !isMoney(v[name]));
        for (const name of bad) wrong(name, 'Check this amount.');
        const paying = parts.reduce((sum, name) => sum + cents(v[name]), v.ticked);
        if (!bad.length && !paying) wrong([], v.split ? 'Enter the amount.' : 'Tick the cheques you give.');
        if (!bad.length && paying > v.owed) wrong([], tooMuch(v.owed));
      } else if (!isPrice(v.amount)) wrong('amount', 'Enter the amount.');
      else if (cents(v.amount) > v.owed) wrong('amount', tooMuch(v.owed));
      if (v.split ? isPrice(v.cheque) : v.method === 'CHEQUE') checkCheque(v, wrong);
    }),
  );
export const oldDebtForm = z.object({ partyId: text('Choose who it is.'), amount, owedFrom: pastDate('Enter the date the debt started.') });

export const cashMoveForm = z
  .object({ amount, reason: z.string(), note: z.string() })
  .refine((v) => v.reason !== 'OTHER' || v.note.trim(), { path: ['note'], error: 'Write a note to say what it was for.' });

export const wastageForm = z
  .object({ itemId: text('Choose the item.'), unit: z.string().optional(), qty: z.string(), reason: z.string(), note: z.string() })
  .superRefine(
    rules((v, wrong) => {
      const problem = v.unit && quantityProblem(grams(v.qty), v.unit, v.unit === 'KG' ? 'Enter the weight.' : 'Enter how many.');
      if (problem) wrong('qty', problem);
      if (v.reason === 'Other' && !v.note.trim()) wrong('note', 'Write a note to say what happened.');
    }),
  );

/** One line of a sale. The price has a box only after "Change the price". */
export const saleLineForm = z.object({ qty: z.number(), unit: z.string(), price: z.string(), priceShown: z.boolean(), printedPrice: z.string().nullish() }).superRefine(
  rules((v, wrong) => {
    const priceBox = v.priceShown ? 'price' : [];
    if (!isPrice(v.price)) wrong(priceBox, 'Check the price.');
    else if (v.printedPrice && cents(v.price) > cents(v.printedPrice)) wrong(priceBox, `${rs(cents(v.printedPrice))} is printed on the pack. It cannot be sold for more.`);
    const problem = quantityProblem(v.qty, v.unit, v.unit === 'KG' ? 'Enter the weight from the scale.' : 'Enter how many.');
    if (problem) wrong([], problem);
  }),
);

/** `parts` is how much of a split payment is paid each way: { CASH, CHEQUE, CARD, CREDIT } */
export const payForm = z
  .object({
    method: z.string(),
    total: z.number(),
    received: z.string(),
    cardType: z.string().nullable(),
    cardLast4: z.string(),
    customerId: z.number().nullish(),
    paidNow: z.string(),
    parts: z.record(z.string(), z.string()),
    ...chequeBoxes,
  })
  .superRefine(
    rules((v, wrong) => {
      const split = v.method === 'SPLIT';
      const uses = (way) => (split ? isPrice(v.parts[way]) : v.method === way);
      if (split) {
        const typed = Object.keys(v.parts).filter((way) => v.parts[way]);
        const bad = typed.filter((way) => !isMoney(v.parts[way]));
        for (const way of bad) wrong(['parts', way], 'Check the amounts.');
        const left = typed.reduce((rest, way) => rest - cents(v.parts[way]), v.total);
        if (!bad.length && left) wrong([], left > 0 ? `${rs(left)} is still left to pay.` : `That is ${rs(-left)} too much.`);
        if (!bad.length && !left && typed.filter(uses).length < 2) wrong([], 'Enter at least two ways to pay.');
      }
      if (v.method === 'CASH') {
        const cash = cents(v.received);
        if (cash === null) wrong('received', 'Enter the cash received.');
        else if (cash < v.total) wrong('received', `That is ${rs(v.total - cash)} short.`);
      }
      if (uses('CARD')) {
        if (!v.cardType) wrong('cardType', 'Choose the card type.');
        if (!/^\d{4}$/.test(v.cardLast4)) wrong('cardLast4', 'Enter the last 4 numbers of the card.');
      }
      if (uses('CHEQUE')) {
        if (!v.customerId) wrong('customerId', 'Choose the customer who gave the cheque.');
        checkCheque(v, wrong);
      }
      if (uses('CREDIT') && !v.customerId) wrong('customerId', 'Choose the customer who is buying on credit.');
      if (v.method === 'CREDIT') {
        if (v.paidNow.trim() && !isMoney(v.paidNow)) wrong('paidNow', 'Check the amount paid now.');
        else if (cents(v.paidNow) >= v.total) wrong('paidNow', 'Nothing is left for credit. Choose Cash instead.');
      }
    }),
  );

const line = z.looseObject({ name: z.string().optional(), unit: z.string().optional(), qty: z.string(), cost: z.string() });
/** `oldDate` is the date the order already has, which may be past by now. */
export const orderForm = z.object({ supplierId: text('Choose the supplier.'), expectedDate: z.string(), oldDate: z.string().nullish(), lines: z.array(line) }).superRefine(
  rules((v, wrong) => {
    if (v.expectedDate && v.expectedDate !== v.oldDate && v.expectedDate < todayText()) wrong('expectedDate', 'This day is already past.');
    if (!v.lines.length) wrong([], 'Add an item first.');
    v.lines.forEach((l, i) => {
      const problem = quantityProblem(grams(l.qty), l.unit, 'Enter how much to order.');
      if (problem) wrong(['lines', i, 'qty'], `${l.name}: ${problem}`);
      if (!isPrice(l.cost)) wrong(['lines', i, 'cost'], `Enter the expected cost of ${l.name}.`);
    });
  }),
);
/** Each line comes with its item: name, unit, cartonQty and trackExpiry. */
export const purchaseForm = z
  .object({ supplierId: text('Choose the supplier.'), receivedDate: pastDate('Enter the purchase date.'), payNow: z.string(), creditDays: z.string(), lines: z.array(line), ...chequeBoxes })
  .superRefine(
    rules((v, wrong) => {
      // The days to pay have a box only after the supplier is chosen.
      const days = v.supplierId && !v.payNow && creditDays('Enter the number of days, like 30.').safeParse(v.creditDays).error;
      if (days) wrong('creditDays', days.issues[0].message);
      if (v.payNow === 'CHEQUE') checkCheque(v, wrong);
      // An ordered item left empty did not come. An item added by hand must be filled in.
      const came = (l) => l.qty.trim() || l.ordered === undefined;
      if (!v.lines.some(came)) wrong([], 'Press what came first, like chicken.');
      v.lines.forEach((l, i) => {
        if (!came(l)) return;
        const [qty, cost] = inUnits(l, l);
        const problem = quantityProblem(qty, l.unit, `Enter how much came. If none came, ${l.ordered === undefined ? 'remove it' : 'leave it empty'}.`);
        if (problem) wrong(['lines', i, 'qty'], `${l.name}: ${problem}`);
        if (!isPrice(l.cost)) wrong(['lines', i, 'cost'], `Enter the cost of ${l.name}.`);
        else if (!(cost > 0)) wrong(['lines', i, 'cost'], `Check the carton cost of ${l.name}.`);
        if (l.sellPrice !== undefined && !isPrice(l.sellPrice)) wrong(['lines', i, 'sellPrice'], `Enter the selling price of ${l.name}.`);
        if (l.trackExpiry && !l.expiryDate) wrong(['lines', i, 'expiryDate'], `Enter the expiry date of ${l.name}.`);
        else if (l.trackExpiry && l.expiryDate < v.receivedDate) wrong(['lines', i, 'expiryDate'], `${l.name} expires before the purchase date. Check the date.`);
      });
    }),
  );

/** Only the prices that were changed */
export const pricesForm = z.object({ prices: z.array(z.object({ name: z.string(), price: z.string() })) }).superRefine(
  rules((v, wrong) => v.prices.forEach((p, i) => !isPrice(p.price) && wrong(['prices', i, 'price'], `Check the price of ${p.name}.`))),
);

/** Only the items that were counted */
export const countForm = z.object({ reason: text('Enter the reason.'), items: z.array(z.object({ name: z.string(), unit: z.string(), text: z.string() })) }).superRefine(
  rules((v, wrong) =>
    v.items.forEach((item, i) => {
      const qty = grams(item.text);
      if (qty === null || qty < 0 || (qty > 0 && quantityProblem(qty, item.unit))) wrong(['items', i, 'text'], `Check the count of ${item.name}.`);
    }),
  ),
);
/** How many of each expiry date. A row's date is null for stock without a date. */
export const countDatesForm = z.object({ unit: z.string(), rows: z.array(z.object({ date: z.string().nullable(), qty: z.string() })) }).superRefine(
  rules((v, wrong) => {
    const seen = new Set();
    v.rows.forEach((r, i) => {
      if (!r.qty.trim() || grams(r.qty) === 0) return;
      if (quantityProblem(grams(r.qty), v.unit, 'missing')) wrong(['rows', i, 'qty'], 'Check the quantities.');
      if (r.date === '') wrong(['rows', i, 'date'], 'Enter the expiry date.');
      if (r.date && seen.has(r.date)) wrong(['rows', i, 'date'], 'The same date is there twice. Put them together.');
      seen.add(r.date);
    });
  }),
);

/** `overTheStock`: more was weighed than there should be. */
export const weighForm = z.object({ weight: z.string(), overTheStock: z.boolean(), reason: z.string() }).superRefine(
  rules((v, wrong) => {
    const qty = grams(v.weight);
    if (qty === null || qty < 0) wrong('weight', 'Type the weight. Type 0 if none is left.');
    else if (qty > 999_999_999) wrong('weight', 'That is too much. Check the number.');
    if (v.overTheStock && !v.reason.trim()) wrong('reason', 'Check the weight. If it is right, write why.');
  }),
);

/** How many of each note, or the total as one figure. Wholesale has only the total. */
export const cashCountForm = z.object({ wholesale: z.boolean(), notes: z.record(z.string(), z.string().optional()) }).superRefine(
  rules(({ wholesale, notes }, wrong) => {
    if (wholesale && !notes.total?.trim()) return wrong(['notes', 'total'], 'Type the cash you counted. If the drawer is empty, enter 0.');
    if (notes.total?.trim()) return isMoney(notes.total) || wrong(['notes', 'total'], 'Check the total cash.');
    const typed = DENOMINATIONS.filter((value) => notes[value]?.trim());
    if (!typed.length) wrong([], 'Enter how many of each there are, or type the total. If the drawer is empty, enter 0.');
    for (const value of typed) if (!/^\d{1,5}$/.test(notes[value].trim())) wrong(['notes', String(value)], `Check how many Rs. ${value} there are.`);
  }),
);
export const closeDayForm = z.object({ needsReason: z.boolean(), reason: z.string(), cashLeft: z.string(), counted: z.number() }).superRefine(
  rules((v, wrong) => {
    if (v.needsReason && !v.reason.trim()) wrong('reason', 'Enter the reason for the difference.');
    if (!isMoney(v.cashLeft)) wrong('cashLeft', 'Enter how much cash stays in the drawer. If none, enter 0.');
    else if (cents(v.cashLeft) > v.counted) wrong('cashLeft', `Only ${rs(v.counted)} was counted.`);
  }),
);
