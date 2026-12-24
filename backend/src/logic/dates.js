const colombo = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo' });

/** Today's date in the shop, as YYYY-MM-DD. The host's own clock runs in UTC. */
export const businessDate = (now = new Date()) => colombo.format(now);
