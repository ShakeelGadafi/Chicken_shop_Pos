/** The shop, and the owner's wholesale. Each has its own day, drawer, bills and customers. The stock is shared. */
export const RETAIL = 'RETAIL';
export const WHOLESALE = 'WHOLESALE';

/** B-12 in the shop, W-12 in wholesale */
export const billCode = (bill) => `${bill.till === WHOLESALE ? 'W' : 'B'}-${bill.bill_no}`;
/** In front of a line in the history, so the two tills are not mixed up. */
export const tillLabel = (till) => (till === WHOLESALE ? 'Wholesale: ' : '');
