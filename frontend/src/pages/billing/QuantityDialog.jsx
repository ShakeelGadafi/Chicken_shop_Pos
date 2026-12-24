import { Delete } from 'lucide-react';
import { useRef, useState } from 'react';
import { ItemPhoto } from '@/components/ItemPhoto';
import { FormError } from '@/components/LoginCard';
import { Button } from '@/components/ui/button';
import { Field, NumberInput, Segmented } from '@/components/ui/form';
import { Modal } from '@/components/ui/modal';
import { amount, cents, centsText, grams, gramsFor, gramsText, lineCents, lineQuantity, perUnit, quantity, rs } from '@/lib/money';
import { cn } from '@/lib/utils';

const PRESETS = [
  ['250 g', '0.250'],
  ['500 g', '0.500'],
  ['1 kg', '1.000'],
  ['1.5 kg', '1.500'],
  ['2 kg', '2.000'],
];
const key = 'h-12 rounded-md border border-line bg-sunken text-lg font-semibold hover:bg-line active:bg-line';

/** Asks for the weight, the amount in rupees, or the number of packs. Also edits a line already on the bill. */
export function QuantityDialog({ item, line, onSave, onClose, returnFocus }) {
  const byWeight = item.unit === 'KG';
  const input = useRef(null);
  const [mode, setMode] = useState('qty'); // qty | money
  const [text, setText] = useState(line ? (byWeight ? gramsText(line.qty) : String(line.qty / 1000)) : byWeight ? '' : '1');
  const [fresh, setFresh] = useState(true); // the next key replaces what is there
  const [priceText, setPriceText] = useState(line?.price === undefined ? null : centsText(line.price)); // null: the item's own price
  const [error, setError] = useState('');

  const ownPrice = cents(item.sellPrice);
  const price = priceText === null ? ownPrice : cents(priceText);
  const typed = mode === 'money' ? cents(text) : grams(text);
  const qty = typed > 0 && price > 0 ? (mode === 'money' ? gramsFor(typed, price) : typed) : 0;

  const press = (char) => {
    setText((old) => (fresh ? char : old + char));
    setFresh(false);
    setError('');
  };
  const choose = (value) => {
    setText(value);
    setFresh(true);
    input.current.focus();
  };

  const submit = (event) => {
    event.preventDefault();
    if (!(price > 0)) return setError('Check the price.');
    if (item.printedPrice && price > cents(item.printedPrice)) {
      return setError(`Rs. ${amount(cents(item.printedPrice))} is printed on the pack. It cannot be sold for more.`);
    }
    if (!qty) return setError(byWeight ? 'Enter the weight from the scale.' : 'Enter how many.');
    if (!byWeight && qty % 1000) return setError('This item is sold in whole units.');
    if (qty > 999_999_999) return setError('That is too much. Check the number.');
    onSave({ qty, price: price === ownPrice ? undefined : price });
  };

  return (
    <Modal
      title={item.name}
      description={`Rs. ${amount(ownPrice)} ${perUnit(item.unit)}, ${quantity(grams(item.stockQty), item.unit)} in stock`}
      onClose={onClose}
      onCloseAutoFocus={returnFocus}
      className="w-[460px]"
    >
      <form onSubmit={submit} className="space-y-3">
        {byWeight && (
          <Segmented
            label="Enter by"
            value={mode}
            onChange={(next) => {
              setMode(next);
              choose('');
            }}
            options={[
              ['qty', 'By weight (kg)'],
              ['money', 'By amount (Rs.)'],
            ]}
          />
        )}
        <div className="flex items-center gap-3 rounded-lg border border-primary/40 bg-primary-tint p-3">
          <ItemPhoto item={item} className="size-14 shrink-0 rounded-md" />
          <label className="min-w-0 flex-1 text-right">
            <span className="text-[13px] text-primary">{mode === 'money' ? 'Amount the customer wants' : byWeight ? 'Weight from the scale' : 'How many'}</span>
            <span className="flex items-baseline justify-end gap-2">
              <input
                ref={input}
                inputMode="decimal"
                autoComplete="off"
                autoFocus
                value={text}
                placeholder="0"
                onFocus={(e) => e.target.select()}
                onChange={(e) => {
                  setText(e.target.value);
                  setFresh(false);
                  setError('');
                }}
                className="w-full min-w-0 bg-transparent text-right text-4xl font-bold tabular-nums outline-none"
              />
              {byWeight && <span className="text-muted">{mode === 'money' ? 'Rs.' : 'kg'}</span>}
            </span>
          </label>
        </div>
        {mode === 'qty' && byWeight && (
          <div className="flex gap-2">
            {PRESETS.map(([label, value]) => (
              <button key={value} type="button" onClick={() => choose(value)} className="h-9 flex-1 rounded-md border border-line text-[13px] hover:bg-sunken">
                {label}
              </button>
            ))}
          </div>
        )}
        <div className="grid grid-cols-3 gap-2" onMouseDown={(e) => e.preventDefault()}>
          {['7', '8', '9', '4', '5', '6', '1', '2', '3', '.', '0'].map((char) => (
            <button key={char} type="button" tabIndex={-1} className={key} onClick={() => press(char)}>
              {char}
            </button>
          ))}
          <button
            type="button"
            tabIndex={-1}
            aria-label="Delete last digit"
            className={cn(key, 'grid place-items-center')}
            onClick={() => {
              setText(fresh ? '' : text.slice(0, -1));
              setFresh(false);
            }}
          >
            <Delete size={20} aria-hidden />
          </button>
        </div>
        {priceText === null ? (
          <button type="button" onClick={() => setPriceText(centsText(ownPrice))} className="text-[13px] font-medium text-primary underline">
            Change the price for this bill
          </button>
        ) : (
          <Field label={`Price for this bill (Rs. ${perUnit(item.unit)})`} hint="Asks for the owner PIN unless you are allowed to change prices">
            <NumberInput value={priceText} onChange={(e) => setPriceText(e.target.value)} />
          </Field>
        )}
        <p className="flex items-baseline justify-between">
          <span className="text-[13px] text-muted">
            {lineQuantity(qty, item.unit)} x {rs(price ?? 0)}
          </span>
          <span className="text-lg font-bold tabular-nums">{rs(lineCents(price ?? 0, qty))}</span>
        </p>
        <FormError>{error}</FormError>
        <div className="flex gap-2">
          <Button variant="outline" size="lg" className="w-28" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" size="lg" className="flex-1">
            {line ? 'Update bill' : 'Add to bill'} (Enter)
          </Button>
        </div>
      </form>
    </Modal>
  );
}
