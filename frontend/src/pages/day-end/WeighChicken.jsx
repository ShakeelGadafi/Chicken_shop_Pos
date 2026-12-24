import { useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { toast } from 'sonner';
import { ItemPhoto } from '@/components/ItemPhoto';
import { FormError } from '@/components/LoginCard';
import { Button } from '@/components/ui/button';
import { Field, NumberInput } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Cell, ListState, Row, Table } from '@/components/ui/table';
import { api } from '@/lib/api';
import { enterMovesOn, keepDraft, readDraft } from '@/lib/dayEnd';
import { grams, gramsText, quantity } from '@/lib/money';
import { problem, useItems, useReconcile, useReconcileRefresh, useSave, useSettings } from '@/lib/queries';
import { cn, formatTime } from '@/lib/utils';

const KEY = 'weigh';
const kg = (value) => quantity(value, 'KG');

const Figure = ({ label, value, className }) => (
  <p className="flex justify-between gap-3 py-1.5">
    <span className="text-muted">{label}</span>
    <span className={cn('font-semibold tabular-nums', className)}>{value}</span>
  </p>
);

function Loss({ used, made, loss, pct, settings, saved }) {
  const over = pct === null || !settings ? null : pct - Number(settings.normalLossPct);
  const level = over === null ? 0 : over >= Number(settings.lossPinPoints) ? 2 : over >= Number(settings.lossWarnPoints) ? 1 : 0;
  return (
    <>
      <Figure label="Whole chicken used" value={kg(used)} />
      <Figure label="Parts made" value={kg(made)} />
      <Figure
        label="Cutting loss"
        value={`${kg(loss)}${pct === null ? '' : `, ${pct.toFixed(1)}%`}`}
        className={cn('text-base', (level === 2 || loss < 0) && 'text-danger', level === 1 && 'text-warn')}
      />
      {settings && <p className="text-xs text-muted">Normal is about {Number(settings.normalLossPct)}%.</p>}
      {level > 0 && loss >= 0 && (
        <p className={cn('mt-2 rounded-md p-2.5 text-[13px]', level === 2 ? 'bg-danger-tint text-danger' : 'bg-warn-tint text-warn')}>
          This loss is {level === 2 && 'much '}higher than normal. Check the weights and the wastage.{level === 2 && !saved && ' Saving it needs the owner PIN.'}
        </p>
      )}
    </>
  );
}

export function WeighChicken() {
  const { day } = useOutletContext();
  const sheet = useReconcile();
  const all = useItems();
  const settings = useSettings().data;
  const refresh = useReconcileRefresh();
  // item id → { text, stockQty: the stock when it was weighed }
  const [entries, setEntries] = useState(() => readDraft(KEY, day.id) ?? {});
  const [again, setAgain] = useState(() => Boolean(readDraft(KEY, day.id)));
  const [reason, setReason] = useState('');

  const items = sheet.data?.items ?? [];
  const done = sheet.data?.done;
  const editing = !done || again;
  const photos = new Map(all.data?.map((i) => [i.id, i]));
  const saved = new Map(done?.lines.map((l) => [l.itemId, l]));

  const keep = (next) => {
    keepDraft(KEY, day.id, Object.keys(next).length ? next : null);
    setEntries(next);
  };
  const weighed = (i) => {
    const qty = grams(entries[i.id]?.text);
    return qty === null || qty < 0 ? null : qty;
  };
  const ready = items.length > 0 && items.every((i) => weighed(i) !== null);
  const change = (i) => weighed(i) - grams(entries[i.id].stockQty);
  const used = ready ? -items.filter((i) => i.role === 'WHOLE').reduce((sum, i) => sum + change(i), 0) : 0;
  const made = ready ? items.filter((i) => i.role === 'PART').reduce((sum, i) => sum + change(i), 0) : 0;
  const wrong = ready && (used < 0 || used - made < 0);

  const { save, busy, error, setError } = useSave(async () => {
    const missing = items.find((i) => weighed(i) === null);
    if (missing) throw problem(`Enter the weight of ${missing.name}. Enter 0 if none is left.`);
    if (wrong && !reason.trim()) throw problem('Check the weights. If they are right, enter the reason.');
    try {
      await api.post('/reconcile', {
        items: items.map((i) => ({ itemId: i.id, stockQty: entries[i.id].stockQty, weighed: gramsText(weighed(i)) })),
        reason: wrong ? reason : '',
      });
    } catch (err) {
      const { code, itemId } = err.response?.data ?? {};
      if (code === 'STOCK_CHANGED') {
        const { [itemId]: _gone, ...rest } = entries;
        keep(rest);
        await refresh();
        throw problem(`${items.find((i) => i.id === itemId)?.name} was sold or changed while you were weighing. Weigh it again.`);
      }
      if (!err.response) throw problem('No answer from the server. Press Save again: it will not be saved twice.');
      throw err;
    }
    keep({});
    setReason('');
    await refresh();
    setAgain(false);
    toast.success('Chicken weighed. Stock now matches the scale.');
  });

  return (
    <ListState query={sheet} isEmpty={!items.length} empty="There are no chicken items. Set them on the Items page.">
      <form
        noValidate
        onKeyDown={enterMovesOn}
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
        className="flex h-full"
      >
        <section className="min-w-0 flex-1 overflow-auto">
          <Table columns={[{ label: 'Item' }, { label: 'System says', right: true }, { label: 'On the scale (kg)', right: true }, { label: 'Cut today', right: true }]}>
            {items.map((i) => (
              <Row key={i.id}>
                <Cell>
                  <span className="flex items-center gap-3">
                    {photos.has(i.id) && <ItemPhoto item={photos.get(i.id)} className="size-9 shrink-0 rounded-md" />}
                    <span>
                      <span className="block font-semibold">{i.name}</span>
                      {i.role === 'WHOLE' && <span className="block text-xs text-muted">Not cut yet</span>}
                    </span>
                  </span>
                </Cell>
                <Cell right className="whitespace-nowrap">
                  {kg(grams(i.stockQty))}
                </Cell>
                <Cell right className="w-44">
                  {editing ? (
                    <NumberInput
                      aria-label={`Weight of ${i.name}`}
                      value={entries[i.id]?.text ?? ''}
                      onChange={(e) => {
                        const text = e.target.value;
                        const { [i.id]: old, ...rest } = entries;
                        keep(text.trim() ? { ...rest, [i.id]: { text, stockQty: old?.stockQty ?? i.stockQty } } : rest);
                        setError('');
                      }}
                      className="font-semibold"
                    />
                  ) : (
                    saved.has(i.id) && kg(grams(saved.get(i.id).weighed))
                  )}
                </Cell>
                <Cell right className="whitespace-nowrap">
                  {editing
                    ? entries[i.id] && weighed(i) !== null && kg(i.role === 'WHOLE' ? -change(i) : change(i))
                    : saved.has(i.id) && kg(Math.abs(grams(saved.get(i.id).made)))}
                </Cell>
              </Row>
            ))}
          </Table>
        </section>
        <aside className="w-80 shrink-0 space-y-3 overflow-auto border-l border-line p-4">
          <h2 className="text-base font-bold">{editing ? 'Weigh what is left' : `Weighed at ${formatTime(done.at)} by ${done.user}`}</h2>
          {editing ? (
            <>
              <p className="text-[13px] text-muted">Put each item on the scale and type the weight. Enter 0 if none is left. Bad pieces go in Stock, Wastage first.</p>
              {ready && <Loss used={used} made={made} loss={used - made} pct={used > 0 ? ((used - made) / used) * 100 : null} settings={settings} />}
              {wrong && (
                <>
                  <p className="rounded-md bg-danger-tint p-2.5 text-[13px] text-danger">
                    There is more chicken than the system has. Check the weights, and that every delivery was entered.
                  </p>
                  <Field label="If the weights are right, why?">
                    <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} />
                  </Field>
                </>
              )}
              <FormError>{error}</FormError>
              <Button type="submit" size="lg" className="w-full" disabled={busy}>
                Save weights
              </Button>
              {done && (
                <Button
                  variant="outline"
                  className="w-full"
                  disabled={busy}
                  onClick={() => {
                    keep({});
                    setError('');
                    setAgain(false);
                  }}
                >
                  Keep the earlier weights
                </Button>
              )}
            </>
          ) : (
            <>
              <Loss
                saved
                used={grams(done.used)}
                made={grams(done.made)}
                loss={grams(done.loss)}
                pct={done.lossPct === null ? null : Number(done.lossPct)}
                settings={settings}
              />
              <p className="text-[13px] text-muted">If chicken is cut or sold after this, or a weight was wrong, weigh everything again. The new weights replace these.</p>
              <Button variant="outline" className="w-full" onClick={() => setAgain(true)}>
                Weigh again
              </Button>
            </>
          )}
        </aside>
      </form>
    </ListState>
  );
}
