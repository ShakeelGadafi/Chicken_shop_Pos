/** What each kind of entry belongs to, for the filter on the history page. */
export const AREAS = {
  items: ['item', 'item_price', 'item_category', 'prices_confirmed'],
  people: ['customer', 'supplier', 'opening_balance'],
  staff: ['user', 'login', 'owner_pin'],
  bills: ['bill_price', 'bill_cancelled', 'held_deleted'],
  stock: ['wastage', 'stock_count', 'reconcile'],
  buying: ['order', 'po_deleted', 'delivery', 'grn_cancelled'],
  money: ['customer_payment', 'supplier_payment', 'payment_cancelled', 'cheque', 'cash_move', 'cash_not_enough', 'cash_count'],
  shop: ['day_opened', 'day_closed', 'settings', 'backup'],
};
/** The entries that carry the id of one record. */
export const RECORDS = { item: ['item', 'item_price'], customer: ['customer'], supplier: ['supplier'], user: ['user'] };

const shown = (value) => (value === null || value === undefined ? '' : value === true ? 'Yes' : value === false ? 'No' : String(value));

/** fields: [[label, (row) => value]]. Gives [{ label, from, to }] for what differs. Without `before`, everything that was filled in. */
export const changesOf = (fields, before, after) =>
  fields
    .map(([label, read]) => ({ label, from: before ? shown(read(before)) : '', to: shown(read(after)) }))
    .filter((c) => c.from !== c.to);
