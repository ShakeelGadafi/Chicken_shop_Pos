import { Printer } from 'lucide-react';
import { useState } from 'react';
import { printReport } from '@/components/Receipt';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { Cell, ListState, Row, Table } from '@/components/ui/table';
import { chickensOf, difference, reportGroups } from '@/lib/dayEnd';
import { amount, cents, grams, quantity } from '@/lib/money';
import { useDays } from '@/lib/queries';
import { cn, formatDate } from '@/lib/utils';

export function PastDays() {
  const days = useDays();
  const [open, setOpen] = useState(null);
  return (
    <>
      <ListState query={days} empty="No closed days to show yet.">
        <Table
          columns={[{ label: 'Day' }, { label: 'Sales', right: true }, { label: 'Cash counted', right: true }, { label: 'Difference', right: true }, { label: 'Wastage', right: true }, { label: 'Closed by' }]}
        >
          {days.data?.map(({ id, report: r }) => (
            <Row key={id} onOpen={() => setOpen(r)}>
              <Cell>
                <button type="button" className="font-semibold whitespace-nowrap text-primary hover:underline">
                  {formatDate(r.businessDate)}
                </button>
              </Cell>
              <Cell right className="font-semibold">
                {amount(cents(r.sales.total))}
              </Cell>
              <Cell right>{amount(cents(r.counted))}</Cell>
              <Cell right className={cn(cents(r.difference) < 0 && 'text-danger', cents(r.difference) > 0 && 'text-warn')}>
                {difference(cents(r.difference))}
              </Cell>
              <Cell right>
                {chickensOf(r).map((c) => (
                  <span key={c.name} className="block whitespace-nowrap">
                    {c.name}: {quantity(grams(c.loss), 'KG')}
                  </span>
                ))}
              </Cell>
              <Cell>{r.closedBy}</Cell>
            </Row>
          ))}
        </Table>
      </ListState>
      {open && (
        <Modal title={formatDate(open.businessDate)} description="Day report, as it was when the day was closed" onClose={() => setOpen(null)}>
          <div className="space-y-3">
            {reportGroups(open).map(([title, rows]) => (
              <section key={title}>
                <h3 className="mb-1 text-[13px] font-bold">{title}</h3>
                {rows.map(([label, value, strong]) => (
                  <p key={label} className={cn('flex justify-between gap-4 py-0.5 text-[13px]', strong && 'font-semibold')}>
                    <span>{label}</span>
                    <span className="tabular-nums">{value}</span>
                  </p>
                ))}
              </section>
            ))}
          </div>
          <Button size="lg" className="mt-4 w-full" onClick={() => printReport(open)}>
            <Printer size={16} aria-hidden />
            Print
          </Button>
        </Modal>
      )}
    </>
  );
}
