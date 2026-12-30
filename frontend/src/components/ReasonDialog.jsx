import { FormError } from '@/components/LoginCard';
import { Button } from '@/components/ui/button';
import { Field, Form } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { useCheck, useForm, useSave } from '@/lib/queries';
import { reasonForm } from '@/lib/schemas';

export function ReasonDialog({ title, description, confirm, suggestions, onConfirm, onClose, children }) {
  const form = useForm({ reason: '' });
  const { check, errors } = useCheck(reasonForm, form.values);
  const { save, busy, error, setError } = useSave(() => {
    check();
    return onConfirm(form.values.reason);
  });
  return (
    <Modal title={title} description={description} busy={busy} onClose={onClose} className="w-[420px]">
      <Form onSave={save} setError={setError} className="space-y-3">
        <Field label="Reason" error={errors.reason}>
          <Input {...form.text('reason')} list="reasons" maxLength={200} autoComplete="off" autoFocus required />
          <datalist id="reasons">
            {suggestions.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </Field>
        {children}
        <FormError>{error}</FormError>
        <div className="flex gap-2">
          <Button variant="outline" size="lg" className="w-28" onClick={onClose} disabled={busy}>
            Back
          </Button>
          <Button type="submit" variant="danger" size="lg" className="flex-1" disabled={busy}>
            {confirm}
          </Button>
        </div>
      </Form>
    </Modal>
  );
}
