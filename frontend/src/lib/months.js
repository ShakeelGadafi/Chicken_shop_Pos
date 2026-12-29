// A month is written as "2026-12", and a day as "2026-12-29".
export const addMonths = (month, n) => {
  const date = new Date(`${month}-01`);
  date.setUTCMonth(date.getUTCMonth() + n);
  return date.toISOString().slice(0, 7);
};
/** [first day, last day] */
export const monthRange = (month) => {
  const end = new Date(`${addMonths(month, 1)}-01`);
  end.setUTCDate(0);
  return [`${month}-01`, end.toISOString().slice(0, 10)];
};
export const addDays = (day, n) => new Date(new Date(day).getTime() + n * 86_400_000).toISOString().slice(0, 10);
export const monthName = (month) => new Date(`${month}-01`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
