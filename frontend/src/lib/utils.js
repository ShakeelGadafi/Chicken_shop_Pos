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

/** "5000.5" → "Rs. 5,000.50". Works on the text, so money never becomes a float. */
export const rupees = (amount) => {
  const [whole, cents = ''] = String(amount).split('.');
  return `Rs. ${whole.replace(/\B(?=(\d{3})+$)/g, ',')}.${cents.padEnd(2, '0')}`;
};

const shopTime = (options) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Colombo', ...options });
const dateFormat = shopTime({ weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const timeFormat = shopTime({ hour: 'numeric', minute: '2-digit', hour12: true });

export const formatDate = (value) => dateFormat.format(new Date(value));
export const formatTime = (value) => timeFormat.format(new Date(value));

export const errorMessage = (error) =>
  error.response?.data?.message ?? 'Cannot reach the server. Check the internet connection.';
