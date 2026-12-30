import { useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { ChequeFields, useCheque } from '@/components/ChequeFields';
import { FormError } from '@/components/LoginCard';
import { Button } from '@/components/ui/button';
import { Checkbox, Field, FieldError, Form, NumberInput, Segmented, Select } from '@/components/ui/form';
import { Modal } from '@/components/ui/modal';
import { api } from '@/lib/api';
import { CARDS } from '@/lib/bill';
import { amount, cents, centsText, gramsText, rs } from '@/lib/money';
import { problem, useCheck, useSave } from '@/lib/queries';
import { payForm } from '@/lib/schemas';
import { cn, daysSince } from '@/lib/utils';
import { CustomerDialog, owes } from '@/pages/Customers';

/** The next round sums a customer is likely to hand over. */
const quickCash = (total) =>
  [...new Set([50_000, 100_000, 500_000].map((note) => Math.ceil(total / note) * note))].filter((v) => v > total);

export const forBackend = (bill, priced) => ({
  heldId: bill.heldId,
  customerId: bill.customerId,
  discount: centsText(priced.discount ?? 0),
  lines: priced.lines.map((l) => ({
    itemId: l.itemId,
    qty: gramsText(l.qty),
    ...(l.changedPrice && { price: centsText(l.price) }),
  })),
});

const WAYS = [
  ['CASH', 'Cash'],
  ['CHEQUE', 'Cheque'],
  ['CARD', 'Card'],
  ['CREDIT', 'Credit'],
];

const Fact = ({ label, value, strong }) => (
  <p className={cn('flex justify-between py-1 text-[13px]', strong && 'text-sm font-bold')}>
    <span>{label}</span>
    <span className="tabular-nums">{value}</span>
  </p>
);

export function PayDialog({ bill, priced, customers, printByDefault, onCustomer, onPaid, onPricesChanged, onClose, returnFocus }) {
  const { total, lines } = priced;
  const queryClient = useQueryClient();
  const formRef = useRef(null);
  const last4 = useRef(null);
  const [method, setMethod] = useState('CASH');
  const [received, setReceived] = useState('');
  const [cardType, setCardType] = useState(null);
  const [cardLast4, setCardLast4] = useState('');
  const cheque = useCheque();
  const [parts, setParts] = useState({ CASH: '', CHEQUE: '', CARD: '', CREDIT: '' }); // of a split payment
  const [adding, setAdding] = useState(false); // a new customer
  const [paidNow, setPaidNow] = useState('');
  const [print, setPrint] = useState(printByDefault);

  const customer = customers.find((c) => c.id === bill.customerId);
  const cash = cents(received);
  const change = cash === null ? null : cash - total;
  const now = cents(paidNow || '0');
  const split = method === 'SPLIT';
  const part = Object.fromEntries(WAYS.map(([key]) => [key, cents(parts[key] || '0')]));
  const left = total - WAYS.reduce((sum, [key]) => sum + (part[key] ?? 0), 0);
  /** Is any of the bill paid this way? */
  const uses = (key) => (split ? part[key] > 0 : method === key);
  const onCredit = split ? (part.CREDIT ?? 0) : total - (now ?? 0);
  const before = customer ? owes(customer) : 0;
  const after = before + onCredit;
  const limit = customer ? cents(customer.creditLimit) : 0;
  const usedPct = limit ? Math.round((after / limit) * 100) : null;

  const { check, errors } = useCheck(payForm, { method, total, received, cardType, cardLast4, customerId: customer?.id, paidNow, parts, ...cheque.values });
  const { save, busy, error, setError } = useSave(async () => {
    check();
    const payment = { method };
    if (method === 'CASH') payment.cashReceived = centsText(cash);
    if (method === 'CARD') Object.assign(payment, { cardType, cardLast4 });
    if (method === 'CHEQUE') Object.assign(payment, cheque.details());
    if (split) {
      Object.assign(payment, {
        cash: centsText(part.CASH),
        cheque: part.CHEQUE ? { amount: centsText(part.CHEQUE), ...cheque.details() } : null,
        card: part.CARD ? { amount: centsText(part.CARD), cardType, cardLast4 } : null,
        credit: centsText(part.CREDIT),
      });
    }
    if (method === 'CREDIT') payment.paidNow = centsText(now);
    try {
      const { data } = await api.post('/bills/pay', {
        ...forBackend(bill, priced),
        requestId: bill.requestId,
        expectedTotal: centsText(total),
        payment,
      });
      onPaid(data, print);
    } catch (err) {
      const code = err.response?.data?.code;
      if (code === 'PRICES_CHANGED' || code === 'ITEM_GONE') return onPricesChanged(err.response.data.message);
      if (!err.response) throw problem('No answer from the server. Try again: the sale will not be saved twice.');
      throw err;
    }
  });

  const onKeyDown = useEffectEvent((event) => {
    if (event.key !== 'F9' || adding) return;
    event.preventDefault();
    if (!event.repeat && !busy) formRef.current.requestSubmit();
  });
  useEffect(() => {
    const listener = (event) => onKeyDown(event);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  const chooseCustomer = (label, list) => (
    <div className="flex items-start gap-2">
      <Field label={label} className="min-w-0 flex-1" error={errors.customerId}>
        <Select required value={bill.customerId ?? ''} onChange={(e) => onCustomer(Number(e.target.value) || null)} autoFocus={!split}>
          <option value="">Choose a customer</option>
          {list.map((c) => (
            <option key={c.id} value={c.id}>
              {c.phone ? `${c.name}, ${c.phone}` : c.name}
            </option>
          ))}
        </Select>
      </Field>
      <Button variant="outline" className="mt-6.5 h-11" onClick={() => setAdding(true)} disabled={busy}>
        <Plus size={16} aria-hidden />
        New customer
      </Button>
    </div>
  );

  return (
    <>
      <Modal title="Take payment" description="Choose how the customer pays" busy={busy} onClose={onClose} onCloseAutoFocus={returnFocus} className="w-[560px]">
        <Form ref={formRef} onSave={save} setError={setError} className="space-y-3">
          <div className="flex items-center justify-between rounded-lg bg-sunken p-4">
            <span>
              Amount to pay
              <span className="block text-[13px] text-muted">
                {lines.length} {lines.length === 1 ? 'item' : 'items'}
              </span>
            </span>
            <span className="text-3xl font-bold tabular-nums">{rs(total)}</span>
          </div>
          <Segmented
            label="Paid by"
            value={method}
            disabled={busy}
            onChange={(next) => {
              setMethod(next);
              setError('');
            }}
            options={[...WAYS, ['SPLIT', 'Split']]}
          />

          {split && (
            <>
              <p>Type how much is paid each way.</p>
              <div className="grid grid-cols-4 gap-2">
                {WAYS.map(([key, label], i) => (
                  <div key={key} className="space-y-1.5">
                    <Field label={label}>
                      <NumberInput
                        aria-invalid={Boolean(errors[`parts.${key}`])}
                        value={parts[key]}
                        placeholder="0.00"
                        autoFocus={i === 0}
                        onChange={(e) => {
                          setParts({ ...parts, [key]: e.target.value });
                          setError('');
                        }}
                        className="px-2 font-semibold"
                      />
                    </Field>
                    <Button
                      variant="outline"
                      size="sm"
                      className="w-full"
                      aria-label={`The rest by ${label.toLowerCase()}`}
                      disabled={busy || left <= 0}
                      onClick={() => setParts({ ...parts, [key]: centsText((part[key] ?? 0) + left) })}
                    >
                      The rest
                    </Button>
                  </div>
                ))}
              </div>
              <p className={cn('flex items-center justify-between rounded-lg px-4 py-2.5 font-bold', left ? 'bg-danger-tint text-danger' : 'bg-good-tint text-good')}>
                <span>{left > 0 ? 'Left to pay' : left < 0 ? 'Too much' : 'The full amount is covered'}</span>
                {left !== 0 && <span className="text-xl tabular-nums">{rs(Math.abs(left))}</span>}
              </p>
              {(uses('CHEQUE') || uses('CREDIT')) &&
                chooseCustomer('Customer', customers.filter((c) => c.canBuyOnCredit || !uses('CREDIT')))}
            </>
          )}

          {method === 'CASH' && (
            <>
              <Field label="Cash received" error={errors.received}>
                <NumberInput value={received} onChange={(e) => setReceived(e.target.value)} autoFocus required className="h-12 text-xl font-bold" />
              </Field>
              <div className="flex gap-2">
                {[total, ...quickCash(total)].map((value, i) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => {
                      setReceived(centsText(value));
                      setError('');
                    }}
                    className={cn('h-10 flex-1 rounded-md border border-line font-semibold tabular-nums hover:bg-sunken', cash === value && 'border-primary bg-primary-tint text-primary')}
                  >
                    {i === 0 ? 'Exact' : amount(value).slice(0, -3)}
                  </button>
                ))}
              </div>
              <div className={cn('flex items-center justify-between rounded-lg p-4 font-bold', change < 0 ? 'bg-danger-tint text-danger' : 'bg-good-tint text-good')}>
                <span>{change < 0 ? 'Still short' : 'Change to give'}</span>
                <span className="text-2xl tabular-nums">{rs(Math.abs(change ?? 0))}</span>
              </div>
            </>
          )}

          {uses('CARD') && (
            <>
              <p>Take {split ? rs(part.CARD) : 'the money'} on the card machine first.</p>
              <div className="space-y-1.5">
                <span className="star text-[13px] font-medium">Card type</span>
                <Segmented
                  label="Card type"
                  value={cardType}
                  disabled={busy}
                  onChange={(next) => {
                    setCardType(next);
                    setError('');
                    last4.current.focus();
                  }}
                  options={Object.entries(CARDS)}
                />
                <FieldError>{errors.cardType}</FieldError>
              </div>
              <Field label="Last 4 numbers of the card (see the card machine slip)" error={errors.cardLast4}>
                <NumberInput
                  ref={last4}
                  required
                  inputMode="numeric"
                  value={cardLast4}
                  placeholder="0000"
                  onChange={(e) => {
                    setCardLast4(e.target.value.replace(/\D/g, '').slice(0, 4));
                    setError('');
                  }}
                  className="h-12 text-xl font-bold tracking-widest"
                />
              </Field>
            </>
          )}

          {uses('CHEQUE') && (
            <>
              {!split && chooseCustomer('Customer who gave the cheque', customers)}
              <ChequeFields cheque={cheque} errors={errors} disabled={busy} />
            </>
          )}

          {uses('CREDIT') && (
            <>
              {!split && (
                <>
                  {chooseCustomer('Credit customer', customers.filter((c) => c.canBuyOnCredit))}
                  <Field label="Paid now (cash)" error={errors.paidNow}>
                    <NumberInput value={paidNow} placeholder="0.00" onChange={(e) => setPaidNow(e.target.value)} />
                  </Field>
                </>
              )}
              {customer && (
                <div className="rounded-lg border border-line px-4 py-2">
                  <Fact label="To pay before this bill" value={rs(before)} />
                  <Fact label="Added now" value={rs(onCredit)} />
                  <Fact strong label="To pay after this bill" value={rs(after)} />
                  <Fact label="Credit limit" value={rs(limit)} />
                  <Fact label="Pay within" value={`${customer.creditDays} days`} />
                </div>
              )}
              {customer && (after > limit || usedPct >= 80) && (
                <p className="rounded-lg bg-warn-tint p-3 text-[13px] text-warn">
                  {after > limit
                    ? 'This goes over their credit limit, so it needs the owner PIN.'
                    : `After this bill they will be at ${usedPct}% of their limit.`}
                  {customer.openBills.length > 0 && ` Their oldest unpaid bill is from ${daysSince(customer.openBills[0].date)}.`}
                </p>
              )}
            </>
          )}

          <Checkbox label="Print receipt" checked={print} onChange={(e) => setPrint(e.target.checked)} />
          {/* Stays in sight when the details are longer than the screen. */}
          <div className="sticky -bottom-5 -mx-5 -mb-5 space-y-3 bg-surface px-5 pt-2 pb-5">
            <FormError>{error}</FormError>
            <div className="flex gap-2">
              <Button variant="outline" size="lg" className="w-28" onClick={onClose} disabled={busy}>
                Back
              </Button>
              <Button type="submit" size="lg" className="flex-1" disabled={busy}>
                {busy ? 'Saving' : method === 'CREDIT' ? 'Save on credit (F9)' : 'Complete sale (F9)'}
              </Button>
            </div>
          </div>
        </Form>
      </Modal>
      {/* Outside the form above, so saving a customer does not also save the sale. */}
      {adding && (
        <CustomerDialog
          onClose={() => setAdding(false)}
          onSaved={async (id) => {
            await queryClient.invalidateQueries({ queryKey: ['customers'] });
            onCustomer(id);
            setError('');
            setAdding(false);
          }}
        />
      )}
    </>
  );
}
