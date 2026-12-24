import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '@/auth/AuthContext';
import { FormError, LoginCard } from '@/components/LoginCard';
import { PinPad } from '@/components/PinPad';
import { Waiting } from '@/components/Waiting';
import { api } from '@/lib/api';
import { canOpen } from '@/lib/permissions';
import { cn, errorMessage, initials } from '@/lib/utils';

export function Login() {
  const { login } = useAuth();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const tiles = useQuery({ queryKey: ['login-tiles'], queryFn: async () => (await api.get('/auth/users')).data });
  const [userId, setUserId] = useState(null);
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (!tiles.data) return <Waiting error={tiles.error} onRetry={tiles.refetch} />;

  const submit = async (typed) => {
    setBusy(true);
    try {
      const user = await login(userId, typed);
      // The person before may have left a page open that this one does not have.
      if (!canOpen(user, pathname)) navigate('/');
    } catch (err) {
      setPin('');
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  // The fourth digit logs in, so nobody has to reach for a button between customers.
  const onPin = (next) => {
    if (busy) return;
    if (!userId) return setError('Choose your name first.');
    setError('');
    setPin(next);
    if (next.length === 4) submit(next);
  };

  return (
    <LoginCard title="Who is working?" subtitle="Choose your name, then enter your PIN">
      <div className="grid max-h-[228px] grid-cols-3 gap-2 overflow-y-auto">
        {tiles.data.users.map((user) => {
          const chosen = user.id === userId;
          return (
            <button
              key={user.id}
              type="button"
              aria-pressed={chosen}
              disabled={busy}
              onClick={() => {
                setUserId(user.id);
                setPin('');
                setError('');
              }}
              className={cn(
                'flex min-h-[108px] flex-col items-center rounded-lg border px-2 py-3 transition-colors focus-visible:outline-offset-[-2px]',
                chosen ? 'border-primary bg-primary-tint' : 'border-line hover:bg-sunken',
              )}
            >
              <span className={cn('mb-2 grid size-10 place-items-center rounded-full font-semibold transition-colors', chosen ? 'bg-primary text-white' : 'bg-primary-tint text-primary')}>
                {initials(user.name)}
              </span>
              <span className="text-[13px] leading-tight font-semibold">{user.name}</span>
              <span className="text-xs text-muted">{user.role === 'OWNER' ? 'Owner' : 'Staff'}</span>
            </button>
          );
        })}
      </div>
      <div className={cn('mt-4 transition-opacity', !userId && 'opacity-50')}>
        <PinPad value={pin} onChange={onPin} onSubmit={() => {}} />
      </div>
      <div className="mt-3 text-center">{busy ? <p className="min-h-5 text-[13px] text-muted">Checking</p> : <FormError>{error}</FormError>}</div>
    </LoginCard>
  );
}
