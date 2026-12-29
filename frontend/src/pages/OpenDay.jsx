import { useQueryClient } from '@tanstack/react-query';
import { Printer } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '@/auth/AuthContext';
import { FormError, LoginCard } from '@/components/LoginCard';
import { printReport } from '@/components/Receipt';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/api';
import { seesReports } from '@/lib/permissions';
import { useDays } from '@/lib/queries';
import { isWholesale, switchTill } from '@/lib/till';
import { errorMessage, formatDate } from '@/lib/utils';

export function OpenDay({ suggestedOpeningCash, backupError }) {
  const { user, logout } = useAuth();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const last = useDays().data?.[0];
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
    navigate('/'); // not back to the page where yesterday was closed
    await queryClient.invalidateQueries({ queryKey: ['day'] });
    setBusy(false);
  };

  return (
    <LoginCard title={isWholesale() ? 'Open the wholesale till' : 'Open the day'} subtitle={`${formatDate(new Date())} · ${user.name}`}>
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
            {isWholesale() ? 'Open wholesale' : 'Open the day'}
          </Button>
        </div>
      </form>
      {user.role === 'OWNER' && (
        <Button variant="outline" className="mt-4 w-full" onClick={switchTill}>
          {isWholesale() ? 'Back to the shop' : 'Go to wholesale'}
        </Button>
      )}
      {last && (
        <Button variant="outline" className="mt-4 w-full" onClick={() => printReport(last.report, { copy: true })}>
          <Printer size={16} aria-hidden />
          Print the report of {formatDate(last.report.businessDate)}
        </Button>
      )}
      {seesReports(user) && (
        <Link to="/reports" className="mt-4 block text-center font-semibold text-primary hover:underline">
          See reports
        </Link>
      )}
      {backupError && (
        <p role="alert" className="mt-4 rounded-md bg-warn-tint p-2.5 text-[13px] text-warn">
          The last backup did not work. Check the USB drive. The owner can try again in Settings, Backup after opening the day.
        </p>
      )}
    </LoginCard>
  );
}
