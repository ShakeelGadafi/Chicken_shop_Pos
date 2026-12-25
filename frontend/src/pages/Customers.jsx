import { useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { PaymentDialog, StatementDialog } from '@/components/CustomerPayment';
import { HistoryButton } from '@/components/History';
import { FormError } from '@/components/LoginCard';
import { Button } from '@/components/ui/button';
import { Checkbox, Chips, Field, Form, NumberInput, SearchBox } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { Badge, Cell, ListState, Row, Table } from '@/components/ui/table';
import { api } from '@/lib/api';
import { billName } from '@/lib/buying';
import { amount, cents, centsText, rs } from '@/lib/money';
import { useBalancesRefresh, useCheck, useCustomers, useForm, useSave } from '@/lib/queries';
import { customerForm, newCustomerForm } from '@/lib/schemas';
import { cn, daysSince, formatDate, isPast } from '@/lib/utils';

export const owes = (customer) => customer.openBills.reduce((sum, b) => sum + cents(b.left), 0);

export function CustomerDialog({ customer, onSaved, onClose }) {
  const form = useForm({
    name: customer?.name ?? '',
    phone: customer?.phone ?? '',
    address: customer?.address ?? '',
    creditLimit: customer ? centsText(cents(customer.creditLimit)) : '',
    creditDays: String(customer?.creditDays ?? 30),
    canBuyOnCredit: customer?.canBuyOnCredit ?? true,
  });
  const { values } = form;
  const limit = cents(values.creditLimit);
  const { check, errors } = useCheck(customer ? customerForm : newCustomerForm, values);
  const { save, busy, error, setError } = useSave(async () => {
    check();
    const body = { ...values, creditLimit: centsText(limit), creditDays: Number(values.creditDays) };
    const saved = (customer ? await api.put(`/customers/${customer.id}`, body) : await api.post('/customers', body)).data;
    toast.success(`${saved.name} saved`);
    await onSaved(saved.id);
  });

  return (
    <Modal
      title={customer ? 'Edit customer' : 'Add credit customer'}
      description="They take goods now and pay later"
      busy={busy}
      onClose={onClose}
      // Over the payment popup autoFocus is lost, and the cursor would start on the X.
      onOpenAutoFocus={(event) => {
        event.preventDefault();
        event.currentTarget.querySelector('[name="name"]').focus();
      }}
    >
      <Form onSave={save} setError={setError} className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Name" error={errors.name}>
            <Input {...form.text('name')} maxLength={120} autoFocus required />
          </Field>
          <Field label="Phone" error={errors.phone}>
            <Input {...form.text('phone')} type="tel" maxLength={40} placeholder="077 123 4567" required={!customer} />
          </Field>
          <Field label="Address" className="col-span-2">
            <Input {...form.text('address')} maxLength={200} />
          </Field>
          <Field label="Credit limit (Rs.)" error={errors.creditLimit}>
            <NumberInput {...form.text('creditLimit')} required />
          </Field>
          <Field label="Pay within (days)" error={errors.creditDays}>
            <NumberInput {...form.text('creditDays')} inputMode="numeric" required />
          </Field>
        </div>
        <Checkbox {...form.tick('canBuyOnCredit')} label="Can buy on credit" hint="Untick to stop new credit bills. What they have to pay stays." />
        {limit > 0 && (
          <p className="rounded-md bg-primary-tint p-3 text-[13px] text-primary">
            A warning shows at 80% of the limit ({rs(Math.round(limit * 0.8))}). Going over the limit asks for the owner PIN.
          </p>
        )}
        <FormError>{error}</FormError>
        <div className="flex gap-2">
          <Button variant="outline" size="lg" className="w-28" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <HistoryButton record="customer" id={customer?.id} name={customer?.name} />
          <Button type="submit" size="lg" className="flex-1" disabled={busy}>
            Save customer
          </Button>
        </div>
      </Form>
    </Modal>
  );
}

export function Customers() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const refresh = useBalancesRefresh();
  const customers = useCustomers();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const { state } = useLocation();
  const [selectedId, setSelectedId] = useState(state?.customerId ?? null);
  const [dialog, setDialog] = useState(null); // 'new' | 'edit' | 'pay' | 'statement'

  const all = (customers.data ?? []).map((c) => ({ ...c, owes: owes(c), limit: cents(c.creditLimit) }));
  const tests = {
    all: () => true,
    owing: (c) => c.owes > 0,
    overdue: (c) => c.openBills.some((b) => isPast(b.dueDate)),
    limit: (c) => c.owes > 0 && c.owes >= c.limit * 0.8,
  };
  const text = query.trim().toLowerCase();
  const shown = all.filter((c) => tests[filter](c) && (c.name.toLowerCase().includes(text) || c.phone.includes(text)));
  const selected = all.find((c) => c.id === selectedId);
  const used = selected?.limit ? Math.min(100, (selected.owes / selected.limit) * 100) : 0;

  return (
    <div className="flex h-full">
      <section className="flex min-w-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center gap-3 border-b border-line p-3">
          <SearchBox label="Name or phone" value={query} onChange={(e) => setQuery(e.target.value)} className="w-60" />
          <Chips
            value={filter}
            onChange={setFilter}
            options={[
              ['all', 'All'],
              ['owing', 'Has to pay'],
              ['overdue', 'Late'],
              ['limit', 'Near the limit'],
            ].map(([key, label]) => [key, label, all.filter(tests[key]).length])}
          />
          <p className="ml-auto font-semibold">To pay us: {rs(all.reduce((sum, c) => sum + c.owes, 0))}</p>
          <div className="flex gap-3">
            <Button variant="outline" onClick={() => navigate('/customers/opening')}>
              Old debts
            </Button>
            <Button onClick={() => setDialog('new')}>
              <Plus size={16} aria-hidden />
              Add customer
            </Button>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          <ListState query={customers} isEmpty={!shown.length} empty={all.length ? 'No customer matches.' : 'No credit customers yet. Press Add customer.'}>
            <Table
              columns={[
                { label: 'Customer' },
                { label: 'Credit limit', right: true },
                { label: 'Bills to pay', right: true },
                { label: 'Oldest bill', right: true },
                { label: 'To pay', right: true },
              ]}
            >
              {shown.map((c) => (
                <Row key={c.id} selected={c.id === selectedId} onOpen={() => setSelectedId(c.id)}>
                  <Cell>
                    <button type="button" className="text-left font-semibold">
                      {c.name}
                    </button>
                    <span className="block text-xs text-muted">{c.phone}</span>
                  </Cell>
                  <Cell right>{amount(c.limit)}</Cell>
                  <Cell right>{c.openBills.length || ''}</Cell>
                  <Cell right>{c.openBills.length ? daysSince(c.openBills[0].date) : ''}</Cell>
                  <Cell right className={cn('font-semibold', c.owes > c.limit && 'text-danger')}>
                    {amount(c.owes)}
                  </Cell>
                </Row>
              ))}
            </Table>
          </ListState>
        </div>
      </section>
      {selected && (
        <aside className="w-[360px] shrink-0 space-y-4 overflow-y-auto border-l border-line p-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-bold">{selected.name}</h2>
              <p className="text-[13px] text-muted">{[selected.phone, selected.address, `${selected.creditDays} days to pay`].filter(Boolean).join(', ')}</p>
            </div>
            <Button variant="outline" size="sm" onClick={() => setDialog('edit')}>
              Edit
            </Button>
          </div>
          {!selected.canBuyOnCredit && <Badge tone="red">Credit stopped</Badge>}
          <div className="rounded-lg bg-sunken p-3">
            <p className="flex justify-between">
              <span className="font-semibold">To pay: {rs(selected.owes)}</span>
              <span className="text-[13px] text-muted">of {rs(selected.limit)}</span>
            </p>
            <div className="mt-2 h-1.5 rounded-full bg-line">
              <div className={cn('h-full rounded-full', used >= 80 ? 'bg-warn' : 'bg-primary')} style={{ width: `${used}%` }} />
            </div>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" className="flex-1" onClick={() => setDialog('statement')}>
              Statement
            </Button>
            <Button className="flex-1" disabled={!selected.owes} onClick={() => setDialog('pay')}>
              Take payment
            </Button>
          </div>
          <h3 className="text-[13px] text-muted">{selected.openBills.length ? 'Bills to pay, oldest first' : 'Nothing to pay.'}</h3>
          <ul className="divide-y divide-line">
            {selected.openBills.map((b) => (
              <li key={b.id} className="flex items-center justify-between py-2.5">
                <span>
                  <span className="font-mono text-[13px]">{billName(b)}</span>
                  <span className="block text-xs text-muted">Pay by {formatDate(b.dueDate)}</span>
                </span>
                <span className="flex items-center gap-2 font-semibold tabular-nums">
                  {amount(cents(b.left))}
                  {isPast(b.dueDate) ? <Badge tone="red">Late</Badge> : <Badge tone="amber">{b.status === 'PARTIAL' ? 'Part paid' : 'Unpaid'}</Badge>}
                </span>
              </li>
            ))}
          </ul>
        </aside>
      )}
      {dialog === 'pay' && (
        <PaymentDialog
          customer={selected}
          owed={selected.owes}
          onClose={() => setDialog(null)}
          onSaved={async () => {
            await refresh();
            setDialog(null);
          }}
        />
      )}
      {dialog === 'statement' && <StatementDialog customer={selected} onClose={() => setDialog(null)} />}
      {(dialog === 'new' || dialog === 'edit') && (
        <CustomerDialog
          customer={dialog === 'edit' ? selected : null}
          onClose={() => setDialog(null)}
          onSaved={async (id) => {
            await queryClient.invalidateQueries({ queryKey: ['customers'] });
            setSelectedId(id);
            setDialog(null);
          }}
        />
      )}
    </div>
  );
}
