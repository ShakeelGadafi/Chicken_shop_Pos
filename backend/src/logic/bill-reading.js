import { z } from 'zod';

// What Claude must answer with. A value it cannot read is null, so it never has to guess.
export const billReading = z.object({
  readable: z.boolean().describe('false when this is not a bill, or it cannot be read'),
  supplierId: z.number().nullable().describe('The id from the supplier list. null when the supplier is not in the list or you are not sure.'),
  supplierName: z.string().describe('The name of the supplier as printed on the bill, or ""'),
  invoiceNo: z.string().describe('The number of the bill, or ""'),
  date: z.string().nullable().describe('The date of the bill as YYYY-MM-DD'),
  total: z.number().nullable().describe('The amount to pay for this bill, after discounts and tax, without any older balance'),
  lines: z.array(
    z.object({
      text: z.string().describe('The item as printed on the bill'),
      itemId: z.number().nullable().describe('The id from the item list. null when it is not in the list or you are not sure.'),
      qty: z.number().nullable().describe('How many came, counted in cartons when inCartons is true, else in the unit of the item'),
      inCartons: z.boolean().describe('true when qty counts cartons, cases or sacks'),
      lineTotal: z.number().nullable().describe('The amount of this whole line after its discount'),
      expiryDate: z.string().nullable().describe('YYYY-MM-DD, only when it is printed on the bill'),
      batchNo: z.string().describe('The batch or lot number of the goods, only when it is printed on the bill, or ""'),
    }),
  ),
});

const isDate = (text) => z.iso.date().safeParse(text).success;
const positive = (value, places) => {
  const rounded = Number(Number(value).toFixed(places));
  return rounded > 0 && rounded < 10_000_000 ? rounded : null;
};

/** Only what can be right: ids that were in the lists, real dates, amounts above zero. The rest is null, for staff to fill in. */
export const cleanReading = (reading, { supplierIds, itemIds, today }) => ({
  supplierId: supplierIds.has(reading.supplierId) ? reading.supplierId : null,
  supplierName: reading.supplierName.trim().slice(0, 100),
  invoiceNo: reading.invoiceNo.trim().slice(0, 60),
  date: isDate(reading.date) && reading.date <= today ? reading.date : null,
  total: positive(reading.total, 2),
  lines: reading.lines
    .filter((l) => l.text.trim())
    .slice(0, 200)
    .map((l) => ({
      text: l.text.trim().slice(0, 100),
      itemId: itemIds.has(l.itemId) ? l.itemId : null,
      qty: positive(l.qty, 3),
      inCartons: l.inCartons,
      lineTotal: positive(l.lineTotal, 2),
      expiryDate: isDate(l.expiryDate) ? l.expiryDate : null,
      batchNo: l.batchNo.trim().slice(0, 40),
    })),
});
