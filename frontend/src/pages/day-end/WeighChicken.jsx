import { useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { toast } from 'sonner';
import { ItemPhoto } from '@/components/ItemPhoto';
import { FormError } from '@/components/LoginCard';
import { NumPad } from '@/components/NumPad';
import { Button } from '@/components/ui/button';
import { Field, Form, NumberInput } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { ListState } from '@/components/ui/table';
import { api } from '@/lib/api';
import { keepDraft, readDraft } from '@/lib/dayEnd';
import { grams, gramsText, quantity, weightKeys, weightText } from '@/lib/money';
import { problem, useCheck, useItems, useReconcile, useReconcileRefresh, useSave, useSettings } from '@/lib/queries';
import { weighForm } from '@/lib/schemas';
import { cn, formatDate, formatTime } from '@/lib/utils';

const kg = (value) => quantity(value, 'KG');

const Figure = ({ label, value, className }) => (
  <p className="flex items-baseline justify-between gap-3 border-b border-line py-2.5 text-base">
    <span>{label}</span>
    <span className={cn('text-xl font-bold tabular-nums', className)}>{value}</span>
  </p>
);

function Loss({ loss, pct, settings, saved }) {
  const over = pct === null || !settings ? null : pct - Number(settings.normalLossPct);
  const level = over === null ? 0 : over >= Number(settings.lossPinPoints) ? 2 : over >= Number(settings.lossWarnPoints) ? 1 : 0;
  return (
    <>
      <Figure
        label={loss < 0 ? 'Too much' : 'Wastage'}
        value={`${kg(Math.abs(loss))}${pct === null ? '' : ` (${pct.toFixed(1)}%)`}`}
        className={cn((level === 2 || loss < 0) && 'text-danger', level === 1 && 'text-warn')}
      />
      {level > 0 && (
        <p className={cn('rounded-md p-2.5', level === 2 ? 'bg-danger-tint text-danger' : 'bg-warn-tint text-warn')}>
          This is {level === 2 && 'much '}more than normal ({Number(settings.normalLossPct)}%). Weigh it again to be sure.{level === 2 && !saved && ' Saving needs the owner PIN.'}
        </p>
      )}
    </>
  );
}

function WeighOne({ sheet, onSaved }) {
  const { day } = useOutletContext();
  const { item, done, sold, stockQty, forDate } = sheet;
  const KEY = `weigh-${item.id}`; // each chicken keeps its own typed weight
  const photo = useItems().data?.find((i) => i.id === item.id);
  const settings = useSettings().data;
  const refresh = useReconcileRefresh();
  // { text, stockQty: the stock when it was weighed }
  const [entry, setEntry] = useState(() => readDraft(KEY, day.id));
  const [again, setAgain] = useState(Boolean(entry));
  const [reason, setReason] = useState('');

  const editing = !done || again;
  const keys = entry?.text ?? ''; // as pressed, see weightText
  const qty = grams(weightText(keys));
  const weighed = qty === null || qty < 0 ? null : qty;
  const stock = grams(entry?.stockQty ?? stockQty);
  const loss = weighed === null ? null : stock - weighed;
  const used = loss + grams(sold);

  const keep = (next) => {
    keepDraft(KEY, day.id, next);
    setEntry(next);
  };

  const type = (text) => {
    keep(text.trim() ? { text, stockQty: entry?.stockQty ?? stockQty } : null);
    setError('');
  };

  const { check, errors } = useCheck(weighForm, { weight: weightText(keys), overTheStock: loss < 0, reason });
  const { save, busy, error, setError } = useSave(async () => {
    check();
    try {
      await api.post('/reconcile', { itemId: item.id, stockQty: entry.stockQty, weighed: gramsText(weighed), reason: loss < 0 ? reason : '' });
    } catch (err) {
      if (err.response?.data?.code === 'STOCK_CHANGED') {
        keep(null);
        await refresh();
        throw problem('Chicken was sold while you were weighing. Weigh it again.');
      }
      if (!err.response) throw problem('No answer from the server. Press Save again: it will not be saved twice.');
      throw err;
    }
    keep(null);
    setReason('');
    await refresh();
    setAgain(false);
    toast.success(`${item.name}: weight saved. Stock now matches the scale.`);
    onSaved();
  });

  return (
      <Form
        onSave={save}
        setError={setError}
        className={cn('mx-auto space-y-4 p-6', editing ? 'max-w-3xl' : 'max-w-lg')}
      >
        <div className="flex items-center gap-4">
          {photo && <ItemPhoto item={photo} className="size-20 shrink-0 rounded-lg" />}
          <div>
            <h2 className="text-xl font-bold">{item.name}</h2>
            <p className="text-muted">
              {!editing ? `Weighed at ${formatTime(done.at)} by ${done.user}` : forDate ? `This weight is for ${formatDate(forDate)}` : 'Weigh all that is left'}
            </p>
          </div>
        </div>
        {editing ? (
          <>
            <p className="rounded-md bg-sunken p-3">{item.hasParts ? 'Put the uncut chicken and all cut parts on the scale together. No bones or waste.' : `Put all the ${item.name.toLowerCase()} on the scale together.`}</p>
            <div className="grid gap-6 md:grid-cols-2">
              <div className="space-y-4">
                <Field label="On the scale (kg)" error={errors.weight}>
                  <NumberInput
                    autoFocus
                    required
                    value={weightText(keys)}
                    placeholder="0.000"
                    onChange={(e) => type(weightKeys(keys, e.target.value))}
                    className="h-16 text-3xl font-bold"
                  />
                </Field>
                <NumPad onPress={(char) => type(keys + char)} onDelete={() => type(keys.slice(0, -1))} />
              </div>
              <div className="space-y-4">
                <div>
                  <Figure label="Sold" value={kg(grams(sold))} />
                  <Figure label="Should be left" value={kg(stock)} />
                  {loss !== null && <Loss loss={loss} pct={used > 0 && loss >= 0 ? (loss / used) * 100 : null} settings={settings} />}
                </div>
                {loss < 0 && (
                  <>
                    <p className="rounded-md bg-danger-tint p-3 text-danger">There is more chicken than there should be. Did you forget to enter a purchase?</p>
                    <Field label="If the weight is right, why?" error={errors.reason}>
                      <Input required value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} />
                    </Field>
                  </>
                )}
                <FormError>{error}</FormError>
                <Button type="submit" size="lg" className="w-full" disabled={busy}>
                  Save weight
                </Button>
                {done && (
                  <Button
                    variant="outline"
                    className="w-full"
                    disabled={busy}
                    onClick={() => {
                      keep(null);
                      setError('');
                      setAgain(false);
                    }}
                  >
                    Keep the earlier weight
                  </Button>
                )}
              </div>
            </div>
          </>
        ) : (
          <>
            <div>
              <Figure label="Sold" value={kg(grams(done.sold))} />
              <Figure label="Left on the scale" value={kg(grams(done.weighed))} />
              <Loss saved loss={grams(done.loss)} pct={done.lossPct === null ? null : Number(done.lossPct)} settings={settings} />
            </div>
            <p className="text-muted">If more chicken is sold today, or the weight was wrong, weigh again. The new weight replaces this one.</p>
            <Button variant="outline" size="lg" className="w-full" onClick={() => setAgain(true)}>
              Weigh again
            </Button>
          </>
        )}
      </Form>
  );
}

/** Each chicken with its own stock is weighed on its own. The first one still to weigh is open. */
export function WeighChicken() {
  const query = useReconcile();
  const items = useItems().data;
  const [picked, setPicked] = useState(null);
  const sheets = query.data ?? [];
  const next = sheets.find((s) => !s.done);
  const sheet = sheets.find((s) => s.item.id === picked) ?? next ?? sheets[0];
  return (
    <ListState query={query} isEmpty={!sheet} empty="Choose the main chicken in Settings first.">
      {sheets.length > 1 && (
        <nav aria-label="Chicken to weigh" className="mx-auto flex max-w-3xl gap-3 px-6 pt-4">
          {sheets.map(({ item, done }) => {
            const photo = items?.find((i) => i.id === item.id);
            const on = item.id === sheet.item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={on}
                onClick={() => setPicked(item.id)}
                className={cn('flex flex-1 items-center gap-3 rounded-lg border p-2.5 text-left hover:bg-sunken', on ? 'border-primary bg-primary-tint outline-1 outline-primary' : 'border-line')}
              >
                {photo && <ItemPhoto item={photo} className="size-11 shrink-0 rounded-md" />}
                <span>
                  <span className="block font-bold">{item.name}</span>
                  <span className={cn('block text-sm', done ? 'text-good' : 'font-semibold text-warn')}>{done ? `Weighed. Wastage ${kg(Math.max(0, grams(done.loss)))}` : 'Not weighed yet'}</span>
                </span>
              </button>
            );
          })}
        </nav>
      )}
      {/* After saving, go on to the next one. When all are done, stay on this one. */}
      {sheet && <WeighOne key={sheet.item.id} sheet={sheet} onSaved={() => setPicked(sheets.find((s) => !s.done && s.item.id !== sheet.item.id)?.item.id ?? sheet.item.id)} />}
    </ListState>
  );
}
