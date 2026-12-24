import { useState } from 'react';
import { toast } from 'sonner';
import { FormError } from '@/components/LoginCard';
import { Button } from '@/components/ui/button';
import { Field, NumberInput, Segmented, Select } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Cell, ListState, Row, Table } from '@/components/ui/table';
import { api } from '@/lib/api';
import { amount, cents, centsText, rs } from '@/lib/money';
import { problem, useCashMoves, useForm, useSave } from '@/lib/queries';
import { cn, formatTime } from '@/lib/utils';

// requestId: the backend uses this to never save one entry twice
const empty = (direction) => ({ requestId: crypto.randomUUID(), direction, reason: direction === 'IN' ? 'CHANGE' : 'ICE', amount: '', note: '' });

export function CashMoves() {
  const moves = useCashMoves();
  const form = useForm(empty('OUT'));
  const { values, set } = form;
  const value = cents(values.amount);

  const { save, busy, error, setError } = useSave(async () => {
    if (!(value > 0)) throw problem('Enter the amount.');
    if (values.reason === 'OTHER' && !values.note.trim()) throw problem('Write a note to say what it was for.');
    try {
      await api.post('/cash-moves', { ...values, amount: centsText(value) });
    } catch (err) {
      if (!err.response) throw problem('No answer from the server. Press Save again: it will not be saved twice.');
      throw err;
    }
    toast.success(`Cash ${values.direction === 'IN' ? 'in' : 'out'} ${rs(value)} saved`);
    set(empty(values.direction));
    await moves.refetch();
  });

  return (
    <div className="flex h-full">
      <section className="min-w-0 flex-1 overflow-auto">
        <ListState query={moves} empty="No cash was put in or taken out today.">
          <Table columns={[{ label: 'When' }, { label: 'What for' }, { label: 'By' }, { label: 'In', right: true }, { label: 'Out', right: true }]}>
            {moves.data?.map((m) => (
              <Row key={m.id}>
                <Cell className="whitespace-nowrap">{formatTime(m.at)}</Cell>
                <Cell>
                  <span className="font-semibold">{m.reason}</span>
                  <span className="block text-xs text-muted">{m.note}</span>
                </Cell>
                <Cell>{m.user}</Cell>
                {['IN', 'OUT'].map((d) => (
                  <Cell key={d} right className={cn('font-semibold', d === 'IN' ? 'text-good' : 'text-danger')}>
                    {m.direction === d && amount(cents(m.amount))}
                  </Cell>
                ))}
              </Row>
            ))}
          </Table>
        </ListState>
      </section>
      <form
        noValidate
        onChange={() => setError('')}
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
        className="w-80 shrink-0 space-y-3 overflow-auto border-l border-line p-4"
      >
        <h2 className="text-base font-bold">Cash in or out</h2>
        <Segmented
          label="In or out"
          options={[
            ['OUT', 'Taken out'],
            ['IN', 'Put in'],
          ]}
          value={values.direction}
          onChange={(direction) => set({ direction, reason: direction === 'IN' ? 'CHANGE' : 'ICE' })}
        />
        <Field label="What for">
          <Select {...form.text('reason')}>
            <option value="CHANGE">Change money</option>
            <option value="ICE">Ice</option>
            <option value="TRANSPORT">Transport</option>
            <option value="OTHER">Other</option>
          </Select>
        </Field>
        <Field label="Amount (Rs.)">
          <NumberInput {...form.text('amount')} className="text-lg font-semibold" />
        </Field>
        <Field label={values.reason === 'OTHER' ? 'Note' : 'Note (optional)'}>
          <Input {...form.text('note')} maxLength={200} autoComplete="off" />
        </Field>
        <FormError>{error}</FormError>
        <Button type="submit" size="lg" className="w-full" disabled={busy}>
          Save
        </Button>
        <p className="text-xs text-muted">Sales, customer payments and supplier payments are counted by themselves. If you made a mistake, enter the opposite.</p>
      </form>
    </div>
  );
}
