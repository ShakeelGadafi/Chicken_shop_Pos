import { mayOpen } from '../logic/permissions.js';
import { AppError } from './error.js';

const EVERYONE = null;
// What each page asks for: [method, path, the pages that use it]. The first match decides.
const RULES = [
  ['GET', /^\/(items|categories|settings|notifications|day\/current)\/?$/i, EVERYONE],
  ['POST', /^\/(auth\/override|day\/open)\/?$/i, EVERYONE],
  ['GET', /^\/home\b/i, ['home']],
  ['GET', /^\/days\b/i, ['home', 'day-end', 'reports']],

  ['POST', /^\/bills\/(pay|hold)\b/i, ['billing']],
  ['POST', /^\/bills\/\d+\/discard\b/i, ['billing', 'bills']],
  ['*', /^\/bills\b/i, ['bills']],

  // A new item or supplier can also be added while a delivery is entered.
  ['POST', /^\/items\/?$/i, ['items', 'buying']],
  ['PUT', /^\/items\/\d+\/photo\b/i, ['items', 'buying']],
  ['*', /^\/(items|categories)\b/i, ['items']],
  ['GET', /^\/suppliers\/?$/i, ['items', 'buying', 'suppliers', 'customers', 'reports']],
  ['POST', /^\/suppliers\/?$/i, ['items', 'buying', 'suppliers']],
  ['*', /^\/suppliers\b/i, ['suppliers']],
  ['GET', /^\/customers\/?$/i, ['billing', 'customers', 'suppliers', 'reports']],
  // A new credit customer can also be added while taking a payment.
  ['POST', /^\/customers\/?$/i, ['billing', 'customers']],
  ['*', /^\/(customers|customer-payments|cheques)\b/i, ['customers']],
  ['*', /^\/opening-balances\b/i, ['customers', 'suppliers']],

  ['*', /^\/stock\//i, ['stock']],
  ['*', /^\/(purchase-orders|deliveries)\b/i, ['buying']],
  ['GET', /^\/supplier-bills\b/i, ['suppliers', 'buying', 'reports']],
  ['*', /^\/(supplier-payments|money-calendar)\b/i, ['suppliers']],
  ['POST', /^\/cash-moves\/?$/i, ['billing', 'day-end']],
  ['*', /^\/(reconcile|cash-moves|day\/(end|count|close))\b/i, ['day-end']],
  ['GET', /^\/reports\b/i, ['reports']],
];

/** Staff reach only what their pages use. Anything not listed above (staff, settings, history, backup) is for the owner. */
export const requirePage = (req, res, next) => {
  if (req.user.role === 'OWNER') return next();
  const rule = RULES.find(([method, path]) => (method === '*' || method === req.method) && path.test(req.path));
  if (!rule) throw new AppError(403, 'OWNER_ONLY', 'Only the owner can do this.');
  const [, , pages] = rule;
  // The billing page shows how many bills are on hold, and opens them.
  const held = pages?.[0] === 'bills' && req.method === 'GET' && req.query.view === 'held';
  if (pages && !mayOpen(req.user, ...pages, ...(held ? ['billing'] : []))) {
    throw new AppError(403, 'PAGE_NOT_ALLOWED', 'You are not allowed to use this page. Ask the owner.');
  }
  next();
};
