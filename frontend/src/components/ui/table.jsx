import { Button } from '@/components/ui/button';
import { cn, errorMessage } from '@/lib/utils';

const tones = {
  plain: 'bg-sunken text-muted',
  blue: 'bg-primary-tint text-primary',
  green: 'bg-good-tint text-good',
  amber: 'bg-warn-tint text-warn',
  red: 'bg-danger-tint text-danger',
};
export const Badge = ({ tone = 'plain', children }) => (
  <span className={cn('inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap', tones[tone])}>{children}</span>
);

/** columns: [{ label, right, required }] */
export const Table = ({ columns, children }) => (
  <table className="w-full text-left">
    <thead className="sticky top-0 bg-sunken text-[13px] text-muted">
      <tr>
        {columns.map((c) => (
          <th key={c.label} scope="col" className={cn('px-4 py-2 font-medium', c.right && 'text-right', c.required && 'star')}>
            {c.label}
          </th>
        ))}
      </tr>
    </thead>
    <tbody>{children}</tbody>
  </table>
);

/** A row that opens something. The first cell should hold a button, so the keyboard can open it too. */
export const Row = ({ selected, onOpen, children }) => (
  <tr onClick={onOpen} className={cn('border-b border-line', 'transition-colors', onOpen && 'cursor-pointer', selected ? 'bg-primary-tint' : 'hover:bg-sunken')}>
    {children}
  </tr>
);
export const Cell = ({ right, className, ...props }) => (
  <td className={cn('px-4 py-2.5', right && 'text-right tabular-nums', className)} {...props} />
);

/** Loading, error and empty states for a list. Shows children once there is something to show. */
export const ListState = ({ query, empty, isEmpty = query.data?.length === 0, children }) => {
  if (query.error && !query.data) {
    return (
      <div className="space-y-3 p-6">
        <p role="alert">{errorMessage(query.error)}</p>
        <Button variant="outline" onClick={() => query.refetch()}>
          Try again
        </Button>
      </div>
    );
  }
  if (!query.data) return <p className="p-6 text-muted">Loading.</p>;
  if (isEmpty) return <p className="px-6 py-16 text-center text-muted">{empty}</p>;
  return children;
};
