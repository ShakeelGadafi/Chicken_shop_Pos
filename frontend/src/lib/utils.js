import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export const cn = (...classes) => twMerge(clsx(classes));

export const initials = (name) =>
  name
    .split(/\s+/)
    .map((word) => word[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

/** The same as purchaseNo in backend/src/logic/buying.js. */
export const purchaseNo = (no) => `Pu ${String(no).padStart(4, '0')}`;

const shopTime = (options) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Colombo', ...options });
const dateFormat = shopTime({ weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const timeFormat = shopTime({ hour: 'numeric', minute: '2-digit', hour12: true });

export const formatDate = (value) => dateFormat.format(new Date(value));
export const formatTime = (value) => timeFormat.format(new Date(value));

const shopDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo' });
/** Has this due date passed? Due today is not late yet. */
export const isPast = (date) => date.slice(0, 10) < shopDate.format(new Date());
export const daysSince = (date) => {
  const days = Math.round((new Date(shopDate.format(new Date())) - new Date(shopDate.format(new Date(date)))) / 86_400_000);
  return days === 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`;
};

export const errorMessage = (error) =>
  error.response?.data?.message ?? 'Cannot reach the server. Check the internet connection.';
