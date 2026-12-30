import { useQueryClient } from '@tanstack/react-query';
import { Printer } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '@/auth/AuthContext';
import { FormError, LoginCard } from '@/components/LoginCard';
import { printReport } from '@/components/Receipt';
import { Button } from '@/components/ui/button';
import { Field, Form, NumberInput } from '@/components/ui/form';
import { api } from '@/lib/api';
import { cents, centsText } from '@/lib/money';
import { seesReports } from '@/lib/permissions';
import { useCheck, useDays, useForm, useSave } from '@/lib/queries';
import { openDayForm } from '@/lib/schemas';
import { isWholesale, switchTill } from '@/lib/till';
import { formatDate } from '@/lib/utils';

export function OpenDay({ suggestedOpeningCash, backupError }) {
  const { user, logout } = useAuth();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const last = useDays().data?.[0];
  const form = useForm({ openingCash: suggestedOpeningCash ?? '' });
  const { check, errors } = useCheck(openDayForm, form.values);

  const { save, busy, error, setError } = useSave(async () => {
    check();
    try {
      await api.post('/day/open', { openingCash: centsText(cents(form.values.openingCash)) });
    } catch (err) {
      // Someone else opened it a moment ago: carry on into their day.
      if (err.response?.data?.code !== 'DAY_ALREADY_OPEN') throw err;
    }
    navigate('/'); // not back to the page where yesterday was closed
    await queryClient.invalidateQueries({ queryKey: ['day'] });
  });

  return (
    <LoginCard title={isWholesale() ? 'Open the wholesale till' : 'Open the day'} subtitle={`${formatDate(new Date())} · ${user.name}`}>
      <Form onSave={save} setError={setError} className="space-y-3">
        <Field label="Opening cash in drawer (Rs.)" error={errors.openingCash}>
          <NumberInput {...form.text('openingCash')} autoFocus required className="text-lg font-semibold" />
        </Field>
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
      </Form>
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
