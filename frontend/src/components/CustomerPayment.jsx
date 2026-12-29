import { useState } from 'react';
import { toast } from 'sonner';
import { ChequeFields, useCheque } from '@/components/ChequeFields';
import { FormError } from '@/components/LoginCard';
import { OldestFirst } from '@/components/OldestFirst';
import { printPayment, printStatement } from '@/components/Receipt';
import { ShareStatement } from '@/components/ShareBill';
import { Button } from '@/components/ui/button';
import { Checkbox, Field, NumberInput, Segmented } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { api } from '@/lib/api';
import { billName, todayText } from '@/lib/buying';
import { amount, cents, centsText, rs } from '@/lib/money';
import { problem, useForm, useSave, useStatement } from '@/lib/queries';
import { formatDate } from '@/lib/utils';

/** `debtId` is the debt this payment is for. Without it the oldest is paid first. */
export function PaymentDialog({ customer, owed, debtId, onSaved, onClose }) {
  const debt = customer.openBills.find((b) => b.id === debtId);
  const [requestId] = useState(() => crypto.randomUUID()); // the backend uses this to never take one payment twice
  const form = useForm({ amount: debt ? centsText(cents(debt.left)) : '', method: 'CASH', intoDrawer: true });
  const cheque = useCheque();
  const { values } = form;
  const paying = cents(values.amount);
  const { save, busy, error, setError } = useSave(async (print) => {
    if (!(paying > 0)) throw problem('Enter the amount.');
    if (paying > owed) throw problem(`${customer.name} has to pay only ${rs(owed)}.`);
    const details = values.method === 'CHEQUE' ? cheque.check() : null;
    let payment;
    try {
      payment = (
        await api.post('/customer-payments', {
          requestId,
          customerId: customer.id,
          amount: centsText(paying),
          method: values.method,
          intoDrawer: values.method === 'CASH' && values.intoDrawer,
          cheque: details,
          debtId,
        })
      ).data;
    } catch (err) {
      if (!err.response) throw problem('No answer from the server. Press Save again: it will not be taken twice.');
      throw err;
    }
    toast.success(`${rs(paying)} taken from ${customer.name}`);
    if (print) printPayment(payment);
    await onSaved();
  });

  return (
    <Modal title="Take payment" description={`${customer.name} has to pay ${rs(owed)}`} busy={busy} onClose={onClose} className="w-[520px]">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          save(true);
        }}
        className="space-y-3"
      >
        <Field label="Amount (Rs.)">
          <NumberInput
            value={values.amount}
            onChange={(e) => {
              form.set({ amount: e.target.value });
              setError('');
            }}
            autoFocus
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
            ['CHEQUE', 'Cheque'],
            ['CARD', 'Card'],
            ['BANK', 'Bank'],
          ]}
        />
        {values.method === 'CHEQUE' && <ChequeFields cheque={cheque} disabled={busy} />}
        {values.method === 'CASH' && <Checkbox {...form.tick('intoDrawer')} label="Put in the shop drawer today" hint="Untick if it went somewhere else, or was already counted on an earlier day" />}
        <div className="max-h-48 overflow-y-auto">
          <OldestFirst first={debt} bills={customer.openBills} paying={paying} owed={owed} />
        </div>
        <FormError>{error}</FormError>
        <div className="flex gap-2">
          <Button variant="outline" size="lg" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="outline" size="lg" className="ml-auto" onClick={() => save(false)} disabled={busy}>
            Save
          </Button>
          <Button type="submit" size="lg" disabled={busy}>
            Save and print
          </Button>
        </div>
      </form>
    </Modal>
  );
}

const entryName = (e) => (e.type === 'PAYMENT' ? `Payment ${e.no}` : billName({ ...e, billNo: e.no }));
const signed = (e) => (e.type === 'PAYMENT' ? -cents(e.amount) : cents(e.amount));

export function StatementDialog({ customer, onClose }) {
  const [from, setFrom] = useState(() => `${todayText().slice(0, 7)}-01`);
  const query = useStatement(customer.id);
  const all = query.data ?? [];
  const before = all.filter((e) => e.date < from).reduce((sum, e) => sum + signed(e), 0);
  const rows = all.filter((e) => e.date >= from).map((e) => ({ key: e.type + e.no + e.date + e.at, date: e.date, name: entryName(e), change: signed(e) }));
  const statement = { customer, from, before, rows, owes: all.reduce((sum, e) => sum + signed(e), 0) };

  return (
    <Modal title="Statement" description={customer.name} onClose={onClose} className="w-[520px]">
      <div className="space-y-3">
        <Field label="From">
          <Input type="date" max={todayText()} value={from} onChange={(e) => setFrom(e.target.value)} />
        </Field>
        {query.isError && <FormError>The statement could not be loaded. Close it and try again.</FormError>}
        <ul className="max-h-[35vh] divide-y divide-line overflow-y-auto border-y border-line">
          <li className="flex justify-between py-2 text-muted">
            Owed before this <span className="tabular-nums">{amount(before)}</span>
          </li>
          {rows.map((r) => (
            <li key={r.key} className="flex justify-between py-2">
              <span>
                {r.name}
                <span className="block text-xs text-muted">{formatDate(r.date)}</span>
              </span>
              <span className="font-semibold tabular-nums">{amount(r.change)}</span>
            </li>
          ))}
        </ul>
        <p className="flex justify-between font-bold">
          To pay now <span className="tabular-nums">{rs(statement.owes)}</span>
        </p>
        <ShareStatement statement={statement} ready={query.data} />
        <div className="flex gap-2">
          <Button variant="outline" size="lg" className="w-28" onClick={onClose}>
            Close
          </Button>
          <Button size="lg" className="flex-1" disabled={!query.data} onClick={() => printStatement(statement)}>
            Print statement
          </Button>
        </div>
      </div>
    </Modal>
  );
}
