// The keys must match backend/src/logic/permissions.js, which is what decides.
export const PERMISSION_GROUPS = [
  [
    'Billing',
    [
      ['billing.sell', 'Sell, hold and reprint bills'],
      ['billing.credit', 'Sell on credit'],
      ['billing.discount', 'Give a discount'],
      ['billing.over_limit', 'Sell past a credit limit'],
      ['billing.cancel', 'Cancel a bill'],
      ['billing.change_price', 'Change a price on a bill'],
    ],
  ],
  [
    'Stock',
    [
      ['stock.grn', 'Receive goods'],
      ['stock.grn_cancel', 'Cancel a delivery'],
      ['stock.wastage', 'Record wastage'],
      ['stock.reconcile', 'Day-end chicken reconcile'],
      ['stock.adjust', 'Adjust stock'],
      ['stock.po', 'Make purchase orders'],
    ],
  ],
  [
    'Money',
    [
      ['money.customer_payment', 'Take payments from credit customers'],
      ['money.cash_out', 'Cash in or out (ice, transport)'],
      ['money.supplier_payment', 'Pay suppliers'],
      ['money.payment_cancel', 'Cancel a payment'],
      ['money.close_day', 'Close the day'],
    ],
  ],
  [
    'Setup and reports',
    [
      ['master.items', 'Edit items and prices'],
      ['master.parties', 'Edit customers and suppliers'],
      ['master.users', 'Manage users, settings and the log'],
      ['reports.view', 'See reports, costs and profit'],
    ],
  ],
];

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

export const seesReports = (user) => user.role === 'OWNER' || user.permissions.includes('reports.view');
