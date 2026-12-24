import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { useAuth } from '@/auth/AuthContext';
import { FormError, LoginCard } from '@/components/LoginCard';
import { PinPad } from '@/components/PinPad';
import { Waiting } from '@/components/Waiting';
import { api } from '@/lib/api';
import { canOpen } from '@/lib/permissions';
import { errorMessage } from '@/lib/utils';

export function Login() {
  const { login } = useAuth();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const shop = useQuery({ queryKey: ['shop-name'], queryFn: async () => (await api.get('/auth/shop')).data });
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (!shop.data) return <Waiting error={shop.error} onRetry={shop.refetch} />;

  const submit = async (typed) => {
    setBusy(true);
    try {
      const user = await login(typed);
      // The person before may have left a page open that this one does not have.
      if (!canOpen(user, pathname)) navigate('/');
      // The PIN chose the person, so say who: a mistyped PIN could be a colleague's.
      toast.success(`Logged in as ${user.name}`);
    } catch (err) {
      setPin('');
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  // The fourth digit logs in, so nobody has to reach for a button between customers.
  const onPin = (next) => {
    if (busy) return;
    setError('');
    setPin(next);
    if (next.length === 4) submit(next);
  };

  return (
    <LoginCard title="Enter your PIN" subtitle="Your PIN opens the shop in your name">
      <PinPad value={pin} onChange={onPin} onSubmit={() => {}} />
      <div className="mt-3 text-center">{busy ? <p className="min-h-5 text-[13px] text-muted">Checking</p> : <FormError>{error}</FormError>}</div>
    </LoginCard>
  );
}
