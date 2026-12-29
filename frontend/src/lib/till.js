// Two tills on one stock: the shop, and the owner's wholesale. Each has its own day, drawer, bills and customers.
const KEY = 'till';

/** Kept in the tab, and forgotten at logout, so the next person starts in the shop. */
export const isWholesale = () => sessionStorage.getItem(KEY) === 'WHOLESALE';
export const leaveWholesale = () => sessionStorage.removeItem(KEY);
/** Loads the page again, so nothing of the other till stays on the screen. */
export const switchTill = () => {
  if (isWholesale()) leaveWholesale();
  else sessionStorage.setItem(KEY, 'WHOLESALE');
  window.location.assign('/');
};

/** B-12 in the shop, W-12 in wholesale */
export const billCode = (billNo) => `${isWholesale() ? 'W' : 'B'}-${billNo}`;
