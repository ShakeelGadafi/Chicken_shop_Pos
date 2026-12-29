import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { FormError } from '@/components/LoginCard';
import { Button } from '@/components/ui/button';
import { Field, NumberInput, Segmented, Select } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { api } from '@/lib/api';
import { cents, centsText, rs } from '@/lib/money';
import { problem, useForm, useSave } from '@/lib/queries';

/** `ownerCash` opens it ready for cash the owner put in. */
export function CashMoveDialog({ ownerCash, onClose, onCloseAutoFocus }) {
  const queryClient = useQueryClient();
  // requestId: the backend uses this to never save one entry twice
  const form = useForm({ requestId: crypto.randomUUID(), ...(ownerCash ? { direction: 'IN', reason: 'OWNER' } : { direction: 'OUT', reason: 'ICE' }), amount: '', note: '' });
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
    queryClient.invalidateQueries({ queryKey: ['cash-moves'] });
    queryClient.invalidateQueries({ queryKey: ['day-end'] });
    onClose();
  });

  return (
    <Modal title="Cash in or out" description="Money in or out of the drawer, apart from sales" busy={busy} onClose={onClose} onCloseAutoFocus={onCloseAutoFocus} className="w-[420px]">
      <form
        noValidate
        onChange={() => setError('')}
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
        className="space-y-3"
      >
        <Segmented
          label="In or out"
          options={[
            ['OUT', 'Taken out'],
            ['IN', 'Put in'],
          ]}
          value={values.direction}
          onChange={(direction) => set({ direction, reason: direction === 'IN' ? 'OWNER' : 'ICE' })}
        />
        <Field label="What for">
          <Select {...form.text('reason')}>
            <option value="OWNER">{values.direction === 'IN' ? 'Owner gave cash' : 'Owner took cash'}</option>
            <option value="CHANGE">Change money</option>
            <option value="ICE">Ice</option>
            <option value="TRANSPORT">Transport</option>
            <option value="OTHER">Other</option>
          </Select>
        </Field>
        <Field label="Amount (Rs.)">
          <NumberInput {...form.text('amount')} className="text-lg font-semibold" autoFocus />
        </Field>
        <Field label={values.reason === 'OTHER' ? 'Note' : 'Note (optional)'}>
          <Input {...form.text('note')} maxLength={200} autoComplete="off" />
        </Field>
        <p className="text-xs text-muted">Sales, customer payments and supplier payments are counted by themselves. If you made a mistake, enter the opposite.</p>
        <FormError>{error}</FormError>
        <div className="flex gap-2">
          <Button variant="outline" size="lg" className="w-28" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" size="lg" className="flex-1" disabled={busy}>
            Save
          </Button>
        </div>
      </form>
    </Modal>
  );
}
