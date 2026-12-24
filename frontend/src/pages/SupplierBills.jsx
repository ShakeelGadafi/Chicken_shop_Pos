import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { toast } from 'sonner';
import { FormError } from '@/components/LoginCard';
import { Button } from '@/components/ui/button';
import { Checkbox, Chips, Field, NumberInput, SearchBox, Segmented } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Badge, Cell, ListState, Row, Table } from '@/components/ui/table';
import { api } from '@/lib/api';
import { dueBadge, splitPayment } from '@/lib/buying';
import { amount, cents, centsText, rs } from '@/lib/money';
import { problem, useBuyingRefresh, useForm, useSave, useSupplierBills, useSuppliers } from '@/lib/queries';
import { daysLeft } from '@/lib/stock';
import { formatDate } from '@/lib/utils';

const billName = (b) => (b.grnNo ? `GRN-${b.grnNo}` : 'Opening balance');
const sumLeft = (bills) => bills.reduce((sum, b) => sum + cents(b.left), 0);

function PaymentForm({ supplier, bills }) {
  const refresh = useBuyingRefresh();
  const empty = () => ({ requestId: crypto.randomUUID(), amount: '', method: 'CASH', fromDrawer: true, chequeNo: '', chequeDate: '' });
  const form = useForm(empty());
  const { values } = form;
  const owed = sumLeft(bills);
  const late = sumLeft(bills.filter((b) => daysLeft(b.dueDate) < 0));
  const paying = cents(values.amount);
  const parts = paying > 0 && paying <= owed ? splitPayment(bills, paying) : [];

  const { save, busy, error, setError } = useSave(async () => {
    if (!(paying > 0)) throw problem('Enter the amount.');
    if (paying > owed) throw problem(`Only ${rs(owed)} is owed to ${supplier.name}.`);
    if (values.method === 'CHEQUE' && !(values.chequeNo.trim() && values.chequeDate)) throw problem('Enter the cheque number and date.');
    try {
      await api.post('/supplier-payments', {
        requestId: values.requestId,
        supplierId: supplier.id,
        amount: centsText(paying),
        method: values.method,
        fromDrawer: values.method === 'CASH' && values.fromDrawer,
        chequeNo: values.method === 'CHEQUE' ? values.chequeNo : '',
        chequeDate: values.method === 'CHEQUE' ? values.chequeDate : null,
      });
    } catch (err) {
      if (!err.response) throw problem('No answer from the server. Press Save again: it will not be paid twice.');
      throw err;
    }
    toast.success(`${rs(paying)} paid to ${supplier.name}`);
    form.set(empty());
    await refresh();
  });

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
      className="flex w-[340px] shrink-0 flex-col border-l border-line"
    >
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
        <div>
          <h2 className="text-base font-bold">{supplier.name}</h2>
          <p className="text-[13px] text-muted">{[supplier.phone, supplier.supplies].filter(Boolean).join(', ')}</p>
        </div>
        <div className="grid grid-cols-2 gap-3 rounded-lg bg-sunken p-3">
          <p className="text-[13px] text-muted">
            Owed in total <span className="block text-base font-bold text-ink tabular-nums">{rs(owed)}</span>
          </p>
          <p className="text-[13px] text-muted">
            Overdue <span className={`block text-base font-bold tabular-nums ${late ? 'text-danger' : 'text-ink'}`}>{rs(late)}</span>
          </p>
        </div>
        <h3 className="font-bold">Record a payment</h3>
        <Field label="Amount (Rs.)">
          <NumberInput
            value={values.amount}
            onChange={(e) => {
              form.set({ amount: e.target.value });
              setError('');
            }}
            className="text-lg font-bold"
          />
        </Field>
        <button type="button" onClick={() => form.set({ amount: centsText(owed) })} className="text-[13px] font-medium text-primary underline">
          Pay everything owed
        </button>
        <Segmented
          label="Paid by"
          value={values.method}
          onChange={(method) => form.set({ method })}
          options={[
            ['CASH', 'Cash'],
            ['BANK', 'Bank'],
            ['CHEQUE', 'Cheque'],
          ]}
        />
        {values.method === 'CASH' && <Checkbox {...form.tick('fromDrawer')} label="Taken from the shop drawer today" hint="Untick if it came from somewhere else, or was already counted on an earlier day" />}
        {values.method === 'CHEQUE' && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Cheque no">
              <Input {...form.text('chequeNo')} maxLength={40} autoComplete="off" />
            </Field>
            <Field label="Cheque date">
              <Input {...form.text('chequeDate')} type="date" />
            </Field>
          </div>
        )}
        <div className="rounded-lg bg-sunken p-3 text-[13px]">
          <p className="mb-1 text-muted">The oldest bill is paid first</p>
          {(parts.length ? parts : bills.map((bill) => ({ bill, part: 0 }))).map(({ bill, part, clears }) => (
            <p key={bill.id} className="flex justify-between py-0.5">
              <span>
                {billName(bill)}, {amount(cents(bill.left))}
              </span>
              <span className="font-semibold">{clears ? 'Paid' : part > 0 ? `${amount(cents(bill.left) - part)} left` : ''}</span>
            </p>
          ))}
        </div>
      </div>
      <footer className="border-t border-line p-4">
        <FormError>{error}</FormError>
        <Button type="submit" size="lg" className="w-full" disabled={busy}>
          Save payment
        </Button>
      </footer>
    </form>
  );
}

export function SupplierBills() {
  const { state } = useLocation();
  const bills = useSupplierBills();
  const suppliers = useSuppliers();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [supplierId, setSupplierId] = useState(state?.supplierId ?? null);

  const all = bills.data ?? [];
  const byId = new Map(suppliers.data?.map((s) => [s.id, s]));
  const tests = {
    all: () => true,
    late: (b) => daysLeft(b.dueDate) < 0,
    soon: (b) => daysLeft(b.dueDate) >= 0 && daysLeft(b.dueDate) <= 7,
    part: (b) => b.status === 'PARTIAL',
  };
  const text = query.trim().toLowerCase();
  const shown = all
    .filter((b) => tests[filter](b) && `${byId.get(b.supplierId)?.name} ${billName(b)} ${b.invoiceNo}`.toLowerCase().includes(text))
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const current = byId.get(all.some((b) => b.supplierId === supplierId) ? supplierId : shown[0]?.supplierId);

  return (
    <div className="flex h-full">
      <section className="flex min-w-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center gap-3 border-b border-line p-3">
          <SearchBox label="Supplier, GRN or invoice no" value={query} onChange={(e) => setQuery(e.target.value)} className="w-64" />
          <Chips
            value={filter}
            onChange={setFilter}
            options={[
              ['all', 'To pay'],
              ['late', 'Overdue'],
              ['soon', 'Due in 7 days'],
              ['part', 'Part paid'],
            ].map(([key, label]) => [key, label, all.filter(tests[key]).length])}
          />
          <p className="ml-auto font-semibold">Total owed: {rs(sumLeft(all))}</p>
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          <ListState query={bills} isEmpty={!shown.length} empty={all.length ? 'No bill matches.' : 'Nothing is owed to suppliers.'}>
            <Table columns={[{ label: 'Supplier' }, { label: 'Bill' }, { label: 'Pay by' }, { label: 'Still owed', right: true }]}>
              {shown.map((b) => {
                const [tone, due] = dueBadge(b);
                return (
                  <Row key={b.id} selected={b.supplierId === current?.id} onOpen={() => setSupplierId(b.supplierId)}>
                    <Cell>
                      <button type="button" className="text-left font-semibold">
                        {byId.get(b.supplierId)?.name}
                      </button>
                      {b.invoiceNo && <span className="block text-xs text-muted">Invoice {b.invoiceNo}</span>}
                    </Cell>
                    <Cell className="font-mono text-[13px] whitespace-nowrap">{billName(b)}</Cell>
                    <Cell>
                      <span className="block whitespace-nowrap">{formatDate(b.dueDate)}</span>
                      <Badge tone={tone}>{due}</Badge>
                    </Cell>
                    <Cell right className="font-semibold">
                      {amount(cents(b.left))}
                      {b.status === 'PARTIAL' && <span className="block text-xs font-normal text-muted">of {amount(cents(b.amount))}</span>}
                    </Cell>
                  </Row>
                );
              })}
            </Table>
          </ListState>
        </div>
      </section>
      {current && <PaymentForm key={current.id} supplier={current} bills={all.filter((b) => b.supplierId === current.id)} />}
    </div>
  );
}
