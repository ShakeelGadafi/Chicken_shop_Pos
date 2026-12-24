import { useOutletContext } from 'react-router-dom';
import { cents, rs } from '@/lib/money';
import { formatDate, formatTime } from '@/lib/utils';

export function Home() {
  const { day } = useOutletContext();
  const facts = [
    ['Business date', formatDate(day.businessDate)],
    ['Opening cash', rs(cents(day.openingCash))],
    ['Opened by', `${day.openedBy}, ${formatTime(day.openedAt)}`],
  ];
  return (
    <div className="p-6">
      <dl className="grid max-w-3xl grid-cols-3 divide-x divide-line rounded-lg border border-line">
        {facts.map(([label, value]) => (
          <div key={label} className="p-4">
            <dt className="text-[13px] text-muted">{label}</dt>
            <dd className="mt-1 text-base font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
