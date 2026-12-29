import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { toast } from 'sonner';
import { checkCheque, ChequeDetails } from '@/components/ChequeFields';
import { FormError } from '@/components/LoginCard';
import { OldestFirst } from '@/components/OldestFirst';
import { SupplierReceipt } from '@/components/SupplierReceipt';
import { Button } from '@/components/ui/button';
import { Checkbox, Chips, Field, NumberInput, SearchBox, Segmented } from '@/components/ui/form';
import { Badge, Cell, ListState, Row, Table } from '@/components/ui/table';
import { api } from '@/lib/api';
import { billName, dueBadge } from '@/lib/buying';
import { amount, cents, centsText, rs } from '@/lib/money';
import { problem, useBuyingRefresh, useForm, usePartyCheques, useSave, useSupplierBills, useSuppliers } from '@/lib/queries';
import { daysLeft } from '@/lib/stock';
import { formatDate } from '@/lib/utils';

/** Customers' cheques that are with us, to tick. */
function PartyCheques({ cheques, ticked, onChange }) {
  if (!cheques.data?.length) return <p className="text-muted">{cheques.isPending ? 'Loading' : cheques.error ? 'The cheques did not load. Try again.' : 'No customer cheques are with us now.'}</p>;
  return (
    <fieldset className="space-y-2">
      <legend className="mb-1 text-[13px] font-medium">Tick the cheques you give</legend>
      {cheques.data.map((c) => (
        <label key={c.id} className="flex cursor-pointer items-start gap-3 rounded-md border border-line p-2.5 has-checked:border-primary has-checked:bg-primary-tint">
          <input type="checkbox" checked={ticked.includes(c.id)} onChange={(e) => onChange(e.target.checked ? [...ticked, c.id] : ticked.filter((id) => id !== c.id))} className="mt-0.5 size-5 accent-primary" />
          <span className="min-w-0 flex-1">
            <span className="flex justify-between gap-2 font-semibold">
              {c.customer} <span className="tabular-nums">{amount(cents(c.amount))}</span>
            </span>
            <span className="block text-[13px] text-muted">{[`No ${c.chequeNo}`, c.bank, c.till === 'WHOLESALE' && 'wholesale'].filter(Boolean).join(', ')}</span>
            <span className="block text-[13px] text-muted">{formatDate(c.chequeDate)}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

/** One part of a split payment. The link puts everything that is left into this part. */
const Part = ({ label, value, onChange, left }) => (
  <div>
    <Field label={label}>
      <NumberInput value={value} placeholder="0.00" onChange={(e) => onChange(e.target.value)} />
    </Field>
    {left > 0 && (
      <button type="button" onClick={() => onChange(centsText((cents(value || '0') ?? 0) + left))} className="mt-1 text-[13px] text-primary underline">
        Put the rest here: {rs(left)}
      </button>
    )}
  </div>
);

const sumLeft = (bills) => bills.reduce((sum, b) => sum + cents(b.left), 0);

function PaymentForm({ supplier, bills, onPaid }) {
  const refresh = useBuyingRefresh();
  const empty = () => ({ requestId: crypto.randomUUID(), amount: '', method: 'CASH', fromDrawer: true, chequeNo: '', chequeBank: '', chequeDate: '', chequeIds: [], split: false, cash: '', bank: '', cheque: '' });
  const form = useForm(empty());
  const { values } = form;
  const owed = sumLeft(bills);
  const late = sumLeft(bills.filter((b) => daysLeft(b.dueDate) < 0));
  const cheques = usePartyCheques();
  const { split } = values;
  const party = !split && values.method === 'PARTY_CHEQUE';
  const part = (name) => cents(values[name] || '0');
  const given = cheques.data?.filter((c) => values.chequeIds.includes(c.id)) ?? [];
  const ticked = given.reduce((sum, c) => sum + cents(c.amount), 0);
  const paying = split ? part('cash') + part('bank') + part('cheque') + ticked : party ? ticked : cents(values.amount);
  const change = (update) => {
    form.set(update);
    setError('');
  };
  const drawer = <Checkbox {...form.tick('fromDrawer')} label="Taken from the shop drawer today" hint="Untick if it came from somewhere else, or was already counted on an earlier day" />;

  const { save, busy, error, setError } = useSave(async () => {
    if (split && ['cash', 'bank', 'cheque'].some((name) => part(name) === null || part(name) < 0)) throw problem('Check the amounts.');
    if (!(paying > 0)) throw problem(party ? 'Tick the cheques you give.' : 'Enter the amount.');
    if (paying > owed) throw problem(`You have to pay ${supplier.name} only ${rs(owed)}.`);
    const byCheque = split ? part('cheque') > 0 : values.method === 'CHEQUE';
    if (byCheque) checkCheque(values);
    let receipt;
    try {
      if (split || party) {
        receipt = await api.post('/supplier-payments/parts', {
          requestId: values.requestId,
          supplierId: supplier.id,
          cash: split ? centsText(part('cash')) : '0',
          fromDrawer: split && part('cash') > 0 && values.fromDrawer,
          bank: split ? centsText(part('bank')) : '0',
          cheque: split && byCheque ? { amount: centsText(part('cheque')), chequeNo: values.chequeNo, chequeBank: values.chequeBank, chequeDate: values.chequeDate } : null,
          chequeIds: given.map((c) => c.id),
        });
      } else {
        receipt = await api.post('/supplier-payments', {
          requestId: values.requestId,
          supplierId: supplier.id,
          amount: centsText(paying),
          method: values.method,
          fromDrawer: values.method === 'CASH' && values.fromDrawer,
          chequeNo: values.method === 'CHEQUE' ? values.chequeNo : '',
          chequeBank: values.method === 'CHEQUE' ? values.chequeBank : '',
          chequeDate: values.method === 'CHEQUE' ? values.chequeDate : null,
        });
      }
    } catch (err) {
      if (!err.response) throw problem('No answer from the server. Press Save again: it will not be paid twice.');
      throw err;
    }
    toast.success(`${rs(paying)} paid to ${supplier.name}`);
    onPaid(receipt.data);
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
            Total to pay <span className="block text-base font-bold text-ink tabular-nums">{rs(owed)}</span>
          </p>
          <p className="text-[13px] text-muted">
            Overdue <span className={`block text-base font-bold tabular-nums ${late ? 'text-danger' : 'text-ink'}`}>{rs(late)}</span>
          </p>
        </div>
        <h3 className="font-bold">Record a payment</h3>
        <Field label="Amount (Rs.)">
          <NumberInput
            value={split || party ? centsText(paying || 0) : values.amount}
            readOnly={split || party}
            onChange={(e) => {
              form.set({ amount: e.target.value });
              setError('');
            }}
            className="text-lg font-bold"
          />
        </Field>
        <div className="flex items-center justify-between gap-2">
          <Button variant="outline" size="sm" aria-pressed={split} onClick={() => change({ split: !split })}>
            {split ? 'One kind only' : 'Split payment'}
          </Button>
          {!split && !party && (
            <button type="button" onClick={() => form.set({ amount: centsText(owed) })} className="text-[13px] font-medium text-primary underline">
              Pay everything owed
            </button>
          )}
        </div>
        {split ? (
          <div className="space-y-3">
            <Part label="Cash" value={values.cash} onChange={(cash) => change({ cash })} left={owed - paying} />
            {part('cash') > 0 && drawer}
            <Part label="Bank" value={values.bank} onChange={(bank) => change({ bank })} left={owed - paying} />
            <Part label="Our cheque" value={values.cheque} onChange={(cheque) => change({ cheque })} left={owed - paying} />
            {part('cheque') > 0 && <ChequeDetails text={form.text} className="space-y-3 rounded-lg bg-sunken p-3" />}
          </div>
        ) : (
          <Segmented
            label="Paid by"
            value={values.method}
            onChange={(method) => {
              form.set({ method });
              setError('');
            }}
            options={[
              ['CASH', 'Cash'],
              ['BANK', 'Bank'],
              ['CHEQUE', 'Cheque'],
              ['PARTY_CHEQUE', 'Party chq'],
            ]}
          />
        )}
        {!split && values.method === 'CASH' && drawer}
        {!split && values.method === 'CHEQUE' && <ChequeDetails text={form.text} className="space-y-3" />}
        {(split || party) && <PartyCheques cheques={cheques} ticked={values.chequeIds} onChange={(chequeIds) => change({ chequeIds })} />}
        <OldestFirst bills={bills} paying={paying} owed={owed} />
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
  const [receipt, setReceipt] = useState(null); // here, not in the form: that goes away when everything is paid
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
              ['late', 'Late'],
              ['soon', 'Due in 7 days'],
              ['part', 'Part paid'],
            ].map(([key, label]) => [key, label, all.filter(tests[key]).length])}
          />
          <p className="ml-auto font-semibold">Total to pay: {rs(sumLeft(all))}</p>
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          <ListState query={bills} isEmpty={!shown.length} empty={all.length ? 'No bill matches.' : 'Nothing to pay to suppliers.'}>
            <Table columns={[{ label: 'Supplier' }, { label: 'Bill' }, { label: 'Pay by' }, { label: 'Still to pay', right: true }]}>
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
      {current && <PaymentForm key={current.id} supplier={current} bills={all.filter((b) => b.supplierId === current.id)} onPaid={setReceipt} />}
      {receipt && <SupplierReceipt receipt={receipt} onClose={() => setReceipt(null)} />}
    </div>
  );
}
