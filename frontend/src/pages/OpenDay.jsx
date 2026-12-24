import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useAuth } from '@/auth/AuthContext';
import { FormError, LoginCard } from '@/components/LoginCard';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/api';
import { errorMessage, formatDate } from '@/lib/utils';

export function OpenDay({ suggestedOpeningCash }) {
  const { user, logout } = useAuth();
  const queryClient = useQueryClient();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    const openingCash = new FormData(event.target).get('openingCash').replaceAll(',', '');
    setBusy(true);
    setError('');
    try {
      await api.post('/day/open', { openingCash });
    } catch (err) {
      // Someone else opened it a moment ago: carry on into their day.
      if (err.response?.data?.code !== 'DAY_ALREADY_OPEN') {
        setError(errorMessage(err));
        return setBusy(false);
      }
    }
    await queryClient.invalidateQueries({ queryKey: ['day'] });
    setBusy(false);
  };

  return (
    <LoginCard title="Open the day" subtitle={`${formatDate(new Date())} · ${user.name}`}>
      <form onSubmit={submit} className="space-y-3">
        <label className="block space-y-1.5 font-medium">
          <span>Opening cash in drawer (Rs.)</span>
          <Input
            name="openingCash"
            inputMode="decimal"
            defaultValue={suggestedOpeningCash ?? ''}
            onFocus={(event) => event.target.select()}
            autoComplete="off"
            autoFocus
            required
            className="text-right text-lg font-semibold tabular-nums"
          />
        </label>
        {suggestedOpeningCash !== null && (
          <p className="text-[13px] text-muted">This is what was left in the drawer at the last close. Count it and correct it if needed.</p>
        )}
        <FormError>{error}</FormError>
        <div className="flex gap-2">
          <Button variant="outline" size="lg" onClick={logout}>
            Switch user
          </Button>
          <Button type="submit" size="lg" className="flex-1" disabled={busy}>
            Open the day
          </Button>
        </div>
      </form>
    </LoginCard>
  );
}
