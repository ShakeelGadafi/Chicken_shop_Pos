// Money is counted in whole cents and weight in whole grams, so sums are always exact.
// The backend works every total out again; these are for the screen.

const parse = (text, places) => {
  const match = /^(-?)(\d{0,9})(?:\.(\d*))?$/.exec(String(text ?? '').replaceAll(',', '').trim());
  if (!match || (!match[2] && !match[3]) || (match[3] ?? '').length > places) return null;
  const value = Number(match[2] + (match[3] ?? '').padEnd(places, '0'));
  return match[1] ? -value : value;
};
const print = (value, places, group) => {
  const digits = String(Math.abs(value)).padStart(places + 1, '0');
  const whole = digits.slice(0, -places);
  return `${value < 0 ? '-' : ''}${group ? whole.replace(/\B(?=(\d{3})+$)/g, ',') : whole}.${digits.slice(-places)}`;
};

/** "1,650.5" → 165050. Anything that is not an amount → null. */
export const cents = (text) => parse(text, 2);
/** "1.25" → 1250 */
export const grams = (text) => parse(text, 3);
/** A weight fills in from the right, like on the scale: keys "1235" show "1.235". With a "." it is read as typed: "1.5". */
export const weightText = (keys) => (/^\d+$/.test(keys) ? (keys / 1000).toFixed(3) : keys);
/** The keys pressed so far, after the box showing weightText(keys) was changed to `next`. */
export const weightKeys = (keys, next) => {
  const shown = weightText(keys);
  if (next.startsWith(shown)) return keys + next.slice(shown.length);
  if (next === shown.slice(0, -1)) return keys.slice(0, -1);
  return next;
};

/** 165050 → "1,650.50" */
export const amount = (value) => print(value, 2, true);
export const rs = (value) => `${value < 0 ? '-' : ''}Rs. ${amount(Math.abs(value))}`;
/** For the backend: 165050 → "1650.50" */
export const centsText = (value) => print(value, 2);
export const gramsText = (value) => print(value, 3);

export const lineCents = (price, qty) => Math.round((price * qty) / 1000);
/** "Rs. 1,000 worth" → the weight in grams */
export const gramsFor = (money, price) => Math.round((money * 1000) / price);
export const roundToRupee = (value) => Math.round(value / 100) * 100;

const UNITS = { KG: 'kg', EACH: '', PACK: 'pack', BOTTLE: 'bottle' };
export const perUnit = (unit) => (unit === 'EACH' ? 'each' : `/ ${UNITS[unit]}`);

/** "42.500 kg", "24 packs", "260" */
export const quantity = (value, unit) => {
  if (unit === 'KG') return `${gramsText(value)} kg`;
  const count = value / 1000;
  return `${count} ${UNITS[unit]}${UNITS[unit] && count !== 1 ? 's' : ''}`.trim();
};
/** What goes on a bill line: "1.250 kg" or "10" */
export const lineQuantity = (value, unit) => (unit === 'KG' ? `${gramsText(value)} kg` : String(value / 1000));
