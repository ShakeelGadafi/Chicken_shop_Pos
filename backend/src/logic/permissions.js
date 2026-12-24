export const PERMISSIONS = {
  'billing.sell': 'Sell, hold a bill, reprint',
  'billing.credit': 'Sell on credit',
  'billing.discount': 'Give a discount',
  'billing.over_limit': "Sell past a customer's credit limit",
  'billing.cancel': 'Cancel a bill',
  'billing.change_price': 'Change a price on a bill',
  'stock.grn': 'Receive goods',
  'stock.grn_cancel': 'Cancel a delivery',
  'stock.wastage': 'Record wastage',
  'stock.reconcile': 'Do the day-end chicken reconcile',
  'stock.adjust': 'Adjust stock',
  'stock.po': 'Make purchase orders',
  'money.customer_payment': 'Take a payment from a credit customer',
  'money.cash_out': 'Cash in or out of the drawer',
  'money.supplier_payment': 'Pay a supplier',
  'money.payment_cancel': 'Cancel a payment',
  'money.close_day': 'Close the day',
  'master.items': 'Edit items and prices',
  'master.parties': 'Edit customers and suppliers',
  'reports.view': 'See reports, cost prices and profit',
};

/** Pages an owner can give to staff. Reports is not here: it follows the permission 'reports.view'. Settings is for the owner only. */
export const PAGES = {
  home: 'Home',
  billing: 'Billing',
  bills: 'Bills',
  items: 'Items',
  stock: 'Stock',
  buying: 'Buying',
  suppliers: 'Suppliers',
  customers: 'Customers',
  'day-end': 'Day end',
};

/** May this person open at least one of these pages? */
export const mayOpen = (user, ...pages) =>
  user.role === 'OWNER' || pages.some((p) => (p === 'reports' ? user.permissions.includes('reports.view') : user.pages.includes(p)));

export const CASHIER_PAGES = ['home', 'billing', 'bills', 'stock', 'buying', 'customers', 'day-end'];
export const CASHIER_PRESET = [
  'billing.sell',
  'billing.credit',
  'billing.discount',
  'stock.grn',
  'stock.wastage',
  'stock.reconcile',
  'money.customer_payment',
  'money.cash_out',
];
