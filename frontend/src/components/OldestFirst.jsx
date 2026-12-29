import { billName, splitPayment } from '@/lib/buying';
import { amount, cents } from '@/lib/money';

/** Shows which bills a payment will clear. `bills` come oldest first, and `first` goes before them. */
export function OldestFirst({ first, bills, paying, owed }) {
  const parts = splitPayment(first ? [first, ...bills.filter((b) => b !== first)] : bills, paying > 0 && paying <= owed ? paying : 0);
  return (
    <div className="rounded-lg bg-sunken p-3 text-[13px]">
      <p className="mb-1 text-muted">{first ? 'The returned cheque is paid first' : 'The oldest bill is paid first'}</p>
      {parts.map(({ bill, part, clears }) => (
        <p key={bill.id} className="flex justify-between py-0.5">
          <span>
            {billName(bill)}, {amount(cents(bill.left))}
          </span>
          <span className="font-semibold">{clears ? 'Paid' : part > 0 ? `${amount(cents(bill.left) - part)} left` : ''}</span>
        </p>
      ))}
    </div>
  );
}
