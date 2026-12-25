import { useAuth } from '@/auth/AuthContext';
import { FormError, LoginCard } from '@/components/LoginCard';
import { Button } from '@/components/ui/button';
import { Field, Form } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { useCheck, useForm, useSave } from '@/lib/queries';
import { unlockForm } from '@/lib/schemas';

export function Unlock() {
  const { unlock } = useAuth();
  const form = useForm({ password: '' });
  const { check, errors } = useCheck(unlockForm, form.values);
  const { save, busy, error, setError } = useSave(() => {
    check();
    return unlock(form.values.password);
  });

  return (
    <LoginCard title="Set up this computer" subtitle="Asked once on each computer">
      <Form onSave={save} setError={setError} className="space-y-3">
        <Field label="Shop password" error={errors.password}>
          <Input {...form.text('password')} type="password" autoComplete="current-password" autoFocus required />
        </Field>
        <FormError>{error}</FormError>
        <Button type="submit" size="lg" className="w-full" disabled={busy}>
          Continue
        </Button>
      </Form>
    </LoginCard>
  );
}
