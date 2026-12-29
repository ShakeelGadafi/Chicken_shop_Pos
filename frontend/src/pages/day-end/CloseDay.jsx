import { useQueryClient } from '@tanstack/react-query';
import { CircleAlert, CircleCheck } from 'lucide-react';
import { useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import { toast } from 'sonner';
import { useAuth } from '@/auth/AuthContext';
import { CashMoveDialog } from '@/components/CashMoveDialog';
import { FormError } from '@/components/LoginCard';
import { printReport } from '@/components/Receipt';
import { Button } from '@/components/ui/button';
import { Checkbox, Field, NumberInput } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { ListState } from '@/components/ui/table';
import { api } from '@/lib/api';
import { DENOMINATIONS, difference, enterMovesOn, keepDraft, readDraft } from '@/lib/dayEnd';
import { amount, cents, centsText, grams, quantity, rs } from '@/lib/money';
import { canOpen } from '@/lib/permissions';
import { problem, useDayEnd, useSave, useSettings } from '@/lib/queries';
import { isWholesale } from '@/lib/till';
import { cn, formatDate } from '@/lib/utils';

const KEY = 'cash-count';
const pieces = (text) => (/^\d{0,5}$/.test(text.trim()) ? Number(text) : null);

const Check = ({ ok, warn, to, action, children }) => {
  const { user } = useAuth();
  return (
    <li className="flex items-center gap-2.5 py-1.5">
      {ok ? <CircleCheck size={18} className="shrink-0 text-good" aria-label="Done" /> : <CircleAlert size={18} className={cn('shrink-0', warn ? 'text-warn' : 'text-danger')} aria-label={warn ? 'Check' : 'To do'} />}
      <span className="flex-1">{children}</span>
      {!ok && canOpen(user, to) && (
        <Link to={to} className="font-semibold whitespace-nowrap text-primary hover:underline">
          {action}
        </Link>
      )}
    </li>
  );
};

const Figure = ({ label, value, className }) => (
  <p className={cn('flex justify-between py-1', className)}>
    <span>{label}</span>
    <span className="tabular-nums">{value}</span>
  </p>
);

/** All the figures of the open day. Lines about the drawer show only when there is something in them. */
function TodayFigures({ today: { bills, sales, drawer } }) {
  const line = (label, text, sign = 1) => [label, sign * cents(text)];
  const moves = [
    line('Old debts paid in cash', drawer.customerPayments),
    line('Owner gave cash', drawer.ownerIn),
    line('Cash in', drawer.cashIn),
    line('Owner took cash', drawer.ownerOut, -1),
    line('Cash out', drawer.cashOut, -1),
    line('Paid to suppliers', drawer.supplierPayments, -1),
  ].filter(([, value]) => value);
  const show = ([label, value]) => <Figure key={label} label={label} value={amount(value)} />;
  return (
    <div className="space-y-3">
      <div className="rounded-lg border border-line px-4 py-2">
        {[line('Cash sale', sales.cash), line('Credit card', sales.card), line('Cheque', sales.cheque), line('Credit', sales.credit)].map(show)}
        <Figure label={`Total sale, ${bills} ${bills === 1 ? 'bill' : 'bills'}`} value={rs(cents(sales.total))} className="mt-1 border-t border-line pt-2 text-lg font-bold" />
      </div>
      <div className="rounded-lg border border-line px-4 py-2">
        {[line('Cash at the start', drawer.opening), line('Cash sale', sales.cash), ...moves].map(show)}
        <Figure label="Cash in hand" value={rs(cents(drawer.expected))} className="mt-1 border-t border-line pt-2 text-lg font-bold" />
      </div>
      <p className="text-[13px] text-muted">Count the cash in the drawer and type it here. It should be the same as cash in hand.</p>
    </div>
  );
}

export function CloseDay() {
  const wholesale = isWholesale();
  const { day } = useOutletContext();
  const queryClient = useQueryClient();
  const state = useDayEnd();
  const limit = cents(useSettings().data?.cashDiffLimit ?? '0');
  const [typed, setTyped] = useState(() => {
    const draft = readDraft(KEY, day.id);
    return wholesale && !draft?.total ? null : draft; // wholesale has no boxes for notes
  }); // null: nothing typed since the last saved count
  const [cashLeft, setCashLeft] = useState('');
  const [reason, setReason] = useState('');
  const [weighLater, setWeighLater] = useState(false);
  const [addingCash, setAddingCash] = useState(false);

  const { chickens = [], held, belowZero = [], count, today, short } = state.data ?? {};
  const notWeighed = chickens.filter((c) => !c.done);
  const mayWeighLater = notWeighed.every((c) => c.mayWait);
  const savedCount = Object.fromEntries(Object.entries(count?.denominations ?? {}).map(([value, n]) => [value, String(n)]));
  // A count saved as one figure has no notes to show.
  const notes = typed ?? ((Object.keys(savedCount).length && !wholesale) || !count ? savedCount : { total: String(Number(count.counted)) });
  const full = notes.total ?? '';
  const fullCents = full.trim() ? cents(full) : null;
  const total = fullCents ?? DENOMINATIONS.reduce((sum, value) => sum + value * 100 * (pieces(notes[value] ?? '') ?? 0), 0);
  const typing = (next) => {
    keepDraft(KEY, day.id, next);
    setTyped(next);
  };

  const counting = useSave(async () => {
    if (full.trim()) {
      if (fullCents === null || fullCents < 0) throw problem('Check the total cash.');
      const { data } = await api.post('/day/count', { total: centsText(fullCents) });
      queryClient.setQueryData(['day-end'], data);
      return typing(null);
    }
    if (wholesale) throw problem('Type the cash you counted. If the drawer is empty, enter 0.');
    const bad = DENOMINATIONS.find((value) => pieces(notes[value] ?? '') === null);
    if (bad) throw problem(`Check how many Rs. ${bad} there are.`);
    if (!DENOMINATIONS.some((value) => notes[value]?.trim())) throw problem('Enter how many of each there are, or type the total. If the drawer is empty, enter 0.');
    const denominations = Object.fromEntries(DENOMINATIONS.filter((v) => notes[v]?.trim()).map((v) => [v, pieces(notes[v])]));
    const { data } = await api.post('/day/count', { denominations });
    queryClient.setQueryData(['day-end'], data);
    typing(null);
  });

  const counted = count && !count.outOfDate && !typed && !short;
  const off = count ? cents(count.difference) : 0;
  const needsReason = Math.abs(off) > limit;
  const waiting = (notWeighed.length > 0 && !(mayWeighLater && weighLater)) || held > 0;
  const left = cents(cashLeft);

  const closing = useSave(async () => {
    if (needsReason && !reason.trim()) throw problem('Enter the reason for the difference.');
    if (left === null || left < 0) throw problem('Enter how much cash stays in the drawer.');
    if (left > cents(count.counted)) throw problem(`Only ${rs(cents(count.counted))} was counted.`);
    try {
      const { data } = await api.post('/day/close', { dayId: day.id, cashLeft: centsText(left), reason: needsReason ? reason : '', weighLater });
      printReport(data);
      toast.success(`${formatDate(day.businessDate)} is closed. ${rs(cents(data.taken))} was taken out of the drawer.`, { duration: 15_000 });
    } catch (err) {
      if (!err.response) throw problem('No answer from the server. Press Close again: it will not be closed twice.');
      if (err.response.data?.code !== 'DAY_CLOSED') {
        state.refetch();
        throw err;
      }
      toast.success('This day is already closed.');
    }
    await queryClient.invalidateQueries({ queryKey: ['day'] });
  });

  return (
    <ListState query={state} isEmpty={false}>
      <div className="grid min-h-full grid-cols-[minmax(0,1fr)_minmax(0,1fr)] divide-x divide-line">
        <form
          noValidate
          onKeyDown={enterMovesOn}
          onSubmit={(event) => {
            event.preventDefault();
            counting.save();
          }}
          className="p-5"
        >
          <h2 className="mb-1 text-base font-bold">{wholesale ? "1. Today's sales and cash" : '1. Count the cash'}</h2>
          {wholesale ? (
            today && <TodayFigures today={today} />
          ) : (
            <>
              <p className="mb-3 text-[13px] text-muted">How many of each are in the drawer? Or type the total at the bottom. You will see what was expected after saving.</p>
              <div className="space-y-1.5">
                {DENOMINATIONS.map((value) => {
                  const n = pieces(notes[value] ?? '');
                  return (
                    <label key={value} className="grid grid-cols-[72px_96px_1fr] items-center gap-3">
                      <span className="text-right font-semibold tabular-nums">{value.toLocaleString('en')}</span>
                      <NumberInput
                        aria-label={`How many Rs. ${value}`}
                        inputMode="numeric"
                        value={notes[value] ?? ''}
                        onChange={(e) => {
                          typing({ ...notes, total: undefined, [value]: e.target.value });
                          counting.setError('');
                        }}
                        className="h-9"
                      />
                      <span className="text-right text-muted tabular-nums">{n ? amount(value * n * 100) : ''}</span>
                    </label>
                  );
                })}
              </div>
            </>
          )}
          <div className="mt-3 flex items-center justify-between gap-3 border-t border-line pt-3 text-lg font-bold">
            <span>{wholesale ? 'Cash counted' : 'Total'}</span>
            <NumberInput
              aria-label="Total cash in the drawer"
              placeholder={wholesale ? '0.00' : 'Or type the total'}
              value={full}
              onChange={(e) => {
                typing({ total: e.target.value });
                counting.setError('');
              }}
              className="h-11 min-w-0 flex-1 text-lg font-bold placeholder:text-sm placeholder:font-normal"
            />
            {!wholesale && <span className="tabular-nums">{rs(total)}</span>}
          </div>
          <FormError>{counting.error}</FormError>
          <Button type="submit" size="lg" className="w-full" variant={counted ? 'outline' : 'primary'} disabled={counting.busy || Boolean(counted)}>
            {counted || (short && count && !typed) ? 'Count saved' : count ? 'Save new count' : 'Save count'}
          </Button>
        </form>

        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            closing.save();
          }}
          className="space-y-5 p-5"
        >
          <section>
            <h2 className="mb-1 text-base font-bold">2. Check</h2>
            <ul>
              {chickens.map(({ id, name, done }) => (
                <Check key={id} ok={Boolean(done)} to="/day-end" action="Weigh now">
                  {done ? `${name} weighed. Wastage ${quantity(grams(done.loss), 'KG')}${done.lossPct ? `, ${done.lossPct}%` : ''}` : `${name} is not weighed yet`}
                </Check>
              ))}
              {notWeighed.length > 0 && (
                <li className="py-1.5 pl-7">
                  {mayWeighLater ? (
                    <Checkbox checked={weighLater} onChange={(e) => setWeighLater(e.target.checked)} label="Weigh tomorrow morning" hint="Weigh before the first chicken sale" />
                  ) : (
                    <span className="text-[13px] text-muted">It was not weighed last time either, so weigh it before closing.</span>
                  )}
                </li>
              )}
              <Check ok={!held} to="/bills/held" action="See bills">
                {held ? `${held} ${held === 1 ? 'bill is' : 'bills are'} still on hold` : 'No bills on hold'}
              </Check>
              {belowZero.length > 0 && (
                <Check warn to="/stock/count" action="Count stock">
                  Stock is below zero: {belowZero.map((i) => `${i.name} (${quantity(grams(i.stockQty), i.unit)})`).join(', ')}. You can still close.
                </Check>
              )}
            </ul>
          </section>

          <section>
            <h2 className="mb-1 text-base font-bold">3. Close</h2>
            {short && (
              <div className="mb-3 space-y-2 rounded-md bg-danger-tint p-3 text-danger">
                <p className="font-bold">{rs(cents(short))} more was paid out than the drawer had</p>
                <p>Who gave this cash? If the owner gave it, write it here: all the cash the owner put in the drawer.</p>
                <Button onClick={() => setAddingCash(true)}>Write the owner&apos;s cash</Button>
                <p className="text-[13px]">If a supplier was not paid from the drawer, open Suppliers, Payments. Cancel that payment. Save it again without the tick &quot;Taken from the shop drawer&quot;.</p>
              </div>
            )}
            {!counted && !short && (
              <p className={count?.outOfDate ? 'rounded-md bg-warn-tint p-2.5 text-warn' : 'text-muted'}>
                {count?.outOfDate && !typed ? 'Cash moved in or out after the count. Count the drawer again.' : 'Save the cash count first.'}
              </p>
            )}
            {counted && (
              <div className="space-y-3">
                <div>
                  <Figure label="Expected" value={rs(cents(count.expected))} />
                  <Figure label="Counted" value={rs(cents(count.counted))} />
                  <Figure label="Difference" value={off ? `Rs. ${difference(off)}` : 'None'} className={cn('text-base font-bold', off ? (needsReason ? 'text-danger' : 'text-warn') : 'text-good')} />
                </div>
                {needsReason && (
                  <Field label="Reason for the difference">
                    <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} autoComplete="off" />
                  </Field>
                )}
                <Field
                  label="Cash to leave in the drawer for tomorrow (Rs.)"
                  hint={left !== null && left >= 0 && left <= cents(count.counted) ? `Take out ${rs(cents(count.counted) - left)}` : 'The rest is taken out'}
                >
                  <NumberInput
                    value={cashLeft}
                    onChange={(e) => {
                      setCashLeft(e.target.value);
                      closing.setError('');
                    }}
                    className="text-lg font-semibold"
                  />
                </Field>
              </div>
            )}
          </section>
          <div>
            <FormError>{closing.error}</FormError>
            <Button type="submit" size="lg" className="w-full" disabled={!counted || waiting || closing.busy}>
              Close {formatDate(day.businessDate)}
            </Button>
            <p className="mt-2 text-xs text-muted">The day report is printed and the data is backed up. A closed day cannot be opened again.</p>
          </div>
        </form>
      </div>
      {addingCash && <CashMoveDialog ownerCash onClose={() => setAddingCash(false)} />}
    </ListState>
  );
}
