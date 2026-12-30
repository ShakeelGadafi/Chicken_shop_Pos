import { useState } from 'react';
import { toast } from 'sonner';
import { PaymentDialog } from '@/components/CustomerPayment';
import { FormError } from '@/components/LoginCard';
import { ReasonDialog } from '@/components/ReasonDialog';
import { Button } from '@/components/ui/button';
import { Chips, Field, NumberInput, SearchBox } from '@/components/ui/form';
import { Badge, Cell, ListState, Row, Table } from '@/components/ui/table';
import { api } from '@/lib/api';
import { billName, todayText } from '@/lib/buying';
import { amount, cents, centsText, rs } from '@/lib/money';
import { problem, useBalancesRefresh, useCheques, useCustomers, useSave } from '@/lib/queries';
import { formatDate, formatTime } from '@/lib/utils';
import { owes } from '@/pages/Customers';

const unpaid = (c) => c.status === 'RETURNED' && cents(c.debt.left) > 0;
const canBank = (c) => c.chequeDate <= todayText();
/** [tone, text] */
const badge = (c) => {
  if (c.status === 'IN_HAND') return canBank(c) ? ['amber', 'Take to the bank'] : ['plain', 'Wait for the date'];
  if (c.status === 'BANKED') return ['blue', 'In the bank'];
  if (c.status === 'GIVEN') return ['blue', `Given to ${c.given.supplier}`];
  if (c.status === 'PASSED') return ['green', 'Money received'];
  return unpaid(c) ? ['red', 'Returned, not paid'] : ['green', 'Returned, paid later'];
};
const PAID_BY = { CASH: 'in cash', CARD: 'by card', BANK: 'by bank transfer' };

/** Everything that happened to a cheque, first to last: [when, who, what, cents] */
const story = (c) =>
  [
    [c.received, `Cheque taken for ${c.billNo ? `bill ${billName(c)}` : `payment ${c.paymentNo}`}`, c.amount],
    c.banked && [c.banked, 'Put in the bank'],
    c.passed && [c.passed, 'Money received', c.amount],
    c.given && [c.given, `Given to ${c.given.supplier}`, c.amount],
    c.returned && [c.returned, `Returned by the bank: ${c.returned.reason}`],
    c.returned && cents(c.returned.charge) > 0 && [c.returned, 'Bank charge added', c.returned.charge],
    ...(c.debt?.payments ?? []).map((p) => [p, `Paid ${p.method === 'CHEQUE' ? `by cheque ${p.chequeNo}` : PAID_BY[p.method]}, payment ${p.paymentNo}`, p.amount]),
  ].filter(Boolean);

export function Cheques() {
  const cheques = useCheques();
  const customers = useCustomers();
  const refresh = useBalancesRefresh();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('hand');
  const [selectedId, setSelectedId] = useState(null);
  const [dialog, setDialog] = useState(null); // 'return' | 'pay'
  const [charge, setCharge] = useState('');

  const all = cheques.data ?? [];
  const tests = {
    hand: (c) => c.status === 'IN_HAND',
    bank: (c) => c.status === 'BANKED',
    given: (c) => c.status === 'GIVEN',
    returned: unpaid,
    done: (c) => c.status === 'PASSED' || (c.status === 'RETURNED' && !unpaid(c)),
    all: () => true,
  };
  const text = query.trim().toLowerCase();
  const shown = all.filter((c) => tests[filter](c) && `${c.chequeNo} ${c.bank ?? ''} ${c.customer.name} ${c.owner ?? ''} ${c.billNo ? billName(c) : ''}`.toLowerCase().includes(text));
  const selected = all.find((c) => c.id === selectedId);
  const customer = selected && customers.data?.find((c) => c.id === selected.customer.id);

  const move = async (step, done, body) => {
    await api.post(`/cheques/${selected.id}/${step}`, body);
    toast.success(done);
    await refresh();
    setDialog(null);
  };
  const { save, busy, error, setError } = useSave(move);
  const open = (id) => {
    setError('');
    setSelectedId(id);
  };
  const markReturned = async (reason) => {
    const value = cents(charge || '0');
    if (value === null || value < 0) throw problem('Check the bank charge.');
    const total = cents(selected.amount) + value;
    await move('return', `${selected.customer.name} has to pay ${rs(total)} again`, { reason, charge: centsText(value) });
  };
  const undo = { BANKED: 'Not put in the bank', PASSED: 'Money not received', RETURNED: 'Not returned' };

  return (
    <div className="flex h-full">
      <section className="flex min-w-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center gap-3 border-b border-line p-3">
          <SearchBox label="Cheque no, name or bank" value={query} onChange={(e) => setQuery(e.target.value)} className="w-60" />
          <Chips
            value={filter}
            onChange={setFilter}
            options={[
              ['hand', 'With us'],
              ['bank', 'In the bank'],
              ['given', 'Given to supplier'],
              ['returned', 'Returned'],
              ['done', 'Finished'],
              ['all', 'All'],
            ].map(([key, label]) => [key, label, all.filter(tests[key]).length])}
          />
          <p className="ml-auto font-semibold">Total: {rs(shown.reduce((sum, c) => sum + (filter === 'returned' ? cents(c.debt.left) : cents(c.amount)), 0))}</p>
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          <ListState query={cheques} isEmpty={!shown.length} empty="No cheques here.">
            <Table columns={[{ label: 'Date on cheque' }, { label: 'Cheque' }, { label: 'Customer' }, { label: 'Amount', right: true }, { label: '' }]}>
              {shown.map((c) => (
                <Row key={c.id} selected={c.id === selectedId} onOpen={() => open(c.id)}>
                  <Cell className="whitespace-nowrap">{formatDate(c.chequeDate)}</Cell>
                  <Cell>
                    <button type="button" className="text-left font-semibold">
                      {c.chequeNo}
                    </button>
                    <span className="block text-xs text-muted">{c.bank}</span>
                  </Cell>
                  <Cell>
                    {c.customer.name}
                    {c.owner && <span className="block text-xs text-muted">Cheque of {c.owner}</span>}
                  </Cell>
                  <Cell right className="font-semibold">
                    {amount(cents(c.amount))}
                  </Cell>
                  <Cell>
                    <Badge tone={badge(c)[0]}>{badge(c)[1]}</Badge>
                  </Cell>
                </Row>
              ))}
            </Table>
          </ListState>
        </div>
      </section>
      {selected && (
        <aside className="w-[360px] shrink-0 space-y-4 overflow-y-auto border-l border-line p-4">
          <div>
            <div className="flex items-start justify-between gap-2">
              <h2 className="text-base font-bold">Cheque {selected.chequeNo}</h2>
              <Badge tone={badge(selected)[0]}>{badge(selected)[1]}</Badge>
            </div>
            <p className="text-2xl font-bold tabular-nums">{rs(cents(selected.amount))}</p>
            <p className="text-[13px] text-muted">{[selected.bank, `date ${formatDate(selected.chequeDate)}`].filter(Boolean).join(', ')}</p>
            <p>
              From <b>{selected.customer.name}</b> {selected.customer.phone}
            </p>
            {selected.owner && <p>Cheque of {selected.owner}</p>}
          </div>

          {unpaid(selected) && (
            <p className="flex justify-between rounded-lg bg-danger-tint p-3 font-bold text-danger">
              <span>Still to pay</span>
              <span className="tabular-nums">{rs(cents(selected.debt.left))}</span>
            </p>
          )}
          <div className="space-y-2">
            {selected.status === 'IN_HAND' &&
              (canBank(selected) ? (
                <Button size="lg" className="w-full" disabled={busy} onClick={() => save('bank', `Cheque ${selected.chequeNo} is in the bank`)}>
                  I put it in the bank
                </Button>
              ) : (
                <p className="rounded-lg bg-sunken p-3">Keep it safe. You can take it to the bank on {formatDate(selected.chequeDate)}.</p>
              ))}
            {selected.status === 'BANKED' && (
              <Button size="lg" className="w-full" disabled={busy} onClick={() => save('pass', `Cheque ${selected.chequeNo}: money received`)}>
                Money received
              </Button>
            )}
            {selected.status === 'GIVEN' && <p className="rounded-lg bg-sunken p-3">{selected.given.supplier} has this cheque. If it was a mistake, cancel it in the shop: Suppliers, Payments.</p>}
            {['BANKED', 'PASSED', 'GIVEN'].includes(selected.status) && (
              <Button
                variant="danger"
                size="lg"
                className="w-full"
                disabled={busy}
                onClick={() => {
                  setCharge('');
                  setDialog('return');
                }}
              >
                Bank returned it
              </Button>
            )}
            {unpaid(selected) && (
              <Button size="lg" className="w-full" disabled={busy || !customer} onClick={() => setDialog('pay')}>
                Take payment again
              </Button>
            )}
            <FormError>{error}</FormError>
          </div>

          <div>
            <h3 className="mb-1 text-[13px] text-muted">What happened</h3>
            <ol className="divide-y divide-line border-y border-line">
              {story(selected).map(([{ at, by }, what, value], i) => (
                <li key={i} className="flex justify-between gap-3 py-2">
                  <span>
                    {what}
                    <span className="block text-xs text-muted">
                      {formatDate(at)} {formatTime(at)}, {by}
                    </span>
                  </span>
                  {value && <span className="font-semibold tabular-nums">{amount(cents(value))}</span>}
                </li>
              ))}
            </ol>
          </div>
          {undo[selected.status] && !selected.debt?.payments.length && (
            <Button variant="outline" size="sm" disabled={busy} onClick={() => save('undo', `Cheque ${selected.chequeNo} is one step back`)}>
              Pressed by mistake? {undo[selected.status]}
            </Button>
          )}
        </aside>
      )}
      {dialog === 'return' && (
        <ReasonDialog
          title="Did the bank return this cheque?"
          description={`${selected.customer.name} will have to pay ${rs(cents(selected.amount))} again.${selected.given ? ` You also have to pay ${selected.given.supplier} again.` : ''}`}
          confirm="Yes, returned"
          suggestions={['No money in the account', 'Account closed', 'Wrong signature', 'Payment stopped', 'Wrong date']}
          onConfirm={markReturned}
          onClose={() => setDialog(null)}
        >
          <Field error={(cents(charge || '0') ?? -1) < 0 && 'Check the bank charge.'} label="Bank charge the customer must pay (Rs.)" hint="Leave empty if there is none">
            <NumberInput value={charge} placeholder="0.00" onChange={(e) => setCharge(e.target.value)} />
          </Field>
        </ReasonDialog>
      )}
      {dialog === 'pay' && (
        <PaymentDialog
          customer={customer}
          owed={owes(customer)}
          debtId={selected.debt.id}
          onClose={() => setDialog(null)}
          onSaved={async () => {
            await refresh();
            setDialog(null);
          }}
        />
      )}
    </div>
  );
}
