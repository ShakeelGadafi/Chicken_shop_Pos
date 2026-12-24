import { FormError } from '@/components/LoginCard';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { useSave } from '@/lib/queries';

export function ReasonDialog({ title, description, confirm, suggestions, onConfirm, onClose, children }) {
  const { save, busy, error } = useSave(onConfirm);
  return (
    <Modal title={title} description={description} busy={busy} onClose={onClose} className="w-[420px]">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          save(new FormData(event.target).get('reason'));
        }}
        className="space-y-3"
      >
        <Field label="Reason">
          <Input name="reason" list="reasons" maxLength={200} autoComplete="off" autoFocus required />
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
      </form>
    </Modal>
  );
}
