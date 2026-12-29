const colombo = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo' });

/** Today's date in the shop, as YYYY-MM-DD. The host's own clock runs in UTC. */
export const businessDate = (now = new Date()) => colombo.format(now);

const clock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Colombo', hour: '2-digit', minute: '2-digit' });
/** Date and time in the shop as a number for a paper, like 20261229-1822. */
export const dateTimeNo = (now = new Date()) => `${businessDate(now)}-${clock.format(now)}`.replace(/-(?=.*-)|:/g, '');
