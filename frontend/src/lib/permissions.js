// The keys must match backend/src/logic/permissions.js, which is what decides.
const LABELS = {
  'billing.sell': 'Sell, hold and reprint bills',
  'billing.credit': 'Sell on credit',
  'billing.discount': 'Give a discount',
  'billing.over_limit': 'Sell past a credit limit',
  'billing.change_price': 'Change a price on a bill',
  'billing.cancel': 'Cancel a bill',
  'master.items': 'Add and edit items and prices',
  'stock.wastage': 'Record wastage',
  'stock.adjust': 'Correct the stock after a count',
  'stock.po': 'Make purchase orders',
  'stock.grn': 'Enter purchases',
  'stock.grn_cancel': 'Cancel a purchase',
  'money.supplier_payment': 'Pay suppliers',
  'money.customer_payment': 'Take payments',
  'money.payment_cancel': 'Cancel a payment',
  'master.parties': 'Edit customers and suppliers',
  'stock.reconcile': 'Weigh the chicken',
  'money.cash_out': 'Cash in or out (ice, transport)',
  'money.close_day': 'Close the day',
};

const page = (key, label, hint, actions = []) => ({ key, label, hint, actions: actions.map((a) => [a, LABELS[a]]) });
/** What the owner can give, and what can be done on each page. Settings is never here: it is for the owner only. */
export const PAGES = [
  page('home', 'Home', "Today's sales and what to check"),
  page('billing', 'Sell', 'The selling screen', ['billing.sell', 'billing.credit', 'billing.discount', 'billing.over_limit', 'billing.change_price', 'money.cash_out']),
  page('bills', 'Bills', 'Past, held and cancelled bills', ['billing.cancel']),
  page('items', 'Items', 'Items, daily prices, categories', ['master.items']),
  page('stock', 'Stock', 'What is in the shop', ['stock.wastage', 'stock.adjust']),
  page('buying', 'Buy', 'Purchases and orders', ['stock.po', 'stock.grn', 'stock.grn_cancel', 'master.items']),
  page('suppliers', 'Suppliers', 'What we have to pay them', ['money.supplier_payment', 'money.payment_cancel', 'master.parties']),
  page('customers', 'Customers', 'What they have to pay us', ['money.customer_payment', 'money.payment_cancel', 'master.parties']),
  page('day-end', 'Close shop', 'Weigh, count cash, close', ['stock.reconcile', 'money.cash_out', 'money.close_day']),
  page('reports', 'Reports', 'Also shows costs and profit on other pages'),
];
const actionsOf = (keys) => PAGES.filter((p) => keys.includes(p.key)).flatMap((p) => p.actions.map(([a]) => a));

export const CASHIER = {
  pages: ['home', 'billing', 'bills', 'stock', 'buying', 'customers', 'day-end'],
  permissions: [
    'billing.sell',
    'billing.credit',
    'billing.discount',
    'stock.grn',
    'stock.wastage',
    'stock.reconcile',
    'money.customer_payment',
    'money.cash_out',
  ],
};

/** Reports is a permission, not a stored page, so these two change both lists together. */
export const hasPage = ({ pages, permissions }, key) => (key === 'reports' ? permissions.includes('reports.view') : pages.includes(key));
export const setPage = ({ pages, permissions }, key, on) => {
  if (key === 'reports') return { permissions: on ? [...permissions, 'reports.view'] : permissions.filter((p) => p !== 'reports.view') };
  const next = on ? [...pages, key] : pages.filter((p) => p !== key);
  // A new page starts with what a cashier may do on it. A page taken away takes its actions with it.
  const started = on ? actionsOf([key]).filter((a) => CASHIER.permissions.includes(a)) : [];
  const kept = permissions.filter((p) => p === 'reports.view' || actionsOf(next).includes(p));
  return { pages: next, permissions: [...new Set([...kept, ...started])] };
};

export const seesReports = (user) => user.role === 'OWNER' || user.permissions.includes('reports.view');

/** May this person open this address? The server checks every request again. */
export const canOpen = (user, path) => {
  if (user.role === 'OWNER') return true;
  if (path === '/bills/held' && user.pages.includes('billing')) return true; // the counter brings held bills back
  return hasPage(user, path.split('/')[1] || 'home');
};
