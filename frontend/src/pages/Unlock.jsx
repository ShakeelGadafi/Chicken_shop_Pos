import { useState } from 'react';
import { useAuth } from '@/auth/AuthContext';
import { FormError, LoginCard } from '@/components/LoginCard';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { errorMessage } from '@/lib/utils';

export function Unlock() {
  const { unlock } = useAuth();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await unlock(new FormData(event.target).get('password'));
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <LoginCard title="Set up this computer" subtitle="Asked once on each computer">
      <form onSubmit={submit} className="space-y-3">
        <label className="block space-y-1.5 font-medium">
          <span>Shop password</span>
          <Input name="password" type="password" autoComplete="current-password" autoFocus required />
        </label>
        <FormError>{error}</FormError>
        <Button type="submit" size="lg" className="w-full" disabled={busy}>
          Continue
        </Button>
      </form>
    </LoginCard>
  );
}
