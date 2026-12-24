import { useQuery } from '@tanstack/react-query';
import { Lock } from 'lucide-react';
import { useState } from 'react';
import { useAuth } from '@/auth/AuthContext';
import { FormError, LoginCard } from '@/components/LoginCard';
import { PinPad } from '@/components/PinPad';
import { Waiting } from '@/components/Waiting';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { cn, errorMessage, formatDate, initials } from '@/lib/utils';

export function Login() {
  const { login } = useAuth();
  const tiles = useQuery({ queryKey: ['login-tiles'], queryFn: async () => (await api.get('/auth/users')).data });
  const [userId, setUserId] = useState(null);
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (!tiles.data) return <Waiting error={tiles.error} onRetry={tiles.refetch} />;

  const submit = async () => {
    if (busy) return;
    if (!userId) return setError('Choose who is working first.');
    setBusy(true);
    try {
      await login(userId, pin);
    } catch (err) {
      setPin('');
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <LoginCard title={tiles.data.shopName} subtitle={formatDate(new Date())}>
      <h2 className="mb-3 font-bold">Who is working?</h2>
      <div className="grid grid-cols-3 gap-2">
        {tiles.data.users.map((user) => (
          <button
            key={user.id}
            type="button"
            aria-pressed={user.id === userId}
            onClick={() => {
              setUserId(user.id);
              setPin('');
              setError('');
            }}
            className={cn(
              'flex flex-col items-center gap-1 rounded-lg border-2 p-3',
              user.id === userId ? 'border-primary bg-primary-tint' : 'border-line hover:bg-sunken',
            )}
          >
            <span className="grid size-9 place-items-center rounded-full bg-primary-tint text-xs font-bold text-primary">{initials(user.name)}</span>
            <span className="text-[13px] font-semibold">{user.name}</span>
            <span className="text-xs text-muted">{user.role === 'OWNER' ? 'Owner' : 'Cashier'}</span>
          </button>
        ))}
      </div>
      <p className="mt-5 text-[13px] text-muted">Enter your 4-digit PIN</p>
      <PinPad value={pin} onChange={setPin} onSubmit={submit} />
      <div className="py-2">
        <FormError>{error}</FormError>
      </div>
      <Button size="lg" className="w-full" disabled={!userId || pin.length < 4 || busy} onClick={submit}>
        <Lock size={16} aria-hidden />
        Log in
      </Button>
    </LoginCard>
  );
}
