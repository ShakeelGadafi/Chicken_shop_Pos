import { useRef, useState } from 'react';
import { ItemPhoto } from '@/components/ItemPhoto';
import { FormError } from '@/components/LoginCard';
import { NumPad } from '@/components/NumPad';
import { Button } from '@/components/ui/button';
import { Field, NumberInput, Segmented } from '@/components/ui/form';
import { Modal } from '@/components/ui/modal';
import { amount, cents, centsText, grams, gramsFor, gramsText, lineCents, lineQuantity, perUnit, quantity, rs, weightKeys, weightText } from '@/lib/money';
import { isLow } from '@/lib/stock';
import { isWholesale } from '@/lib/till';
import { cn } from '@/lib/utils';

/** Asks for the weight, the amount in rupees, or the number of packs. Also edits a line already on the bill. */
export function QuantityDialog({ item, line, onSave, onClose, returnFocus }) {
  const byWeight = item.unit === 'KG';
  const wholesale = isWholesale();
  const input = useRef(null);
  const [mode, setMode] = useState('qty'); // qty | money
  const [text, setText] = useState(line ? (byWeight ? gramsText(line.qty) : String(line.qty / 1000)) : byWeight ? '' : '1');
  const [fresh, setFresh] = useState(true); // the next key replaces what is there
  const [priceText, setPriceText] = useState(line?.price === undefined ? (wholesale ? centsText(cents(item.sellPrice)) : null) : centsText(line.price)); // null: the item's own price
  const [error, setError] = useState('');

  const stock = grams(item.stockQty);
  const ownPrice = cents(item.sellPrice);
  const price = priceText === null ? ownPrice : cents(priceText);
  const cost = cents(item.costPrice);
  const weighing = byWeight && mode === 'qty';
  const shown = weighing ? weightText(text) : text;
  const typed = mode === 'money' ? cents(text) : grams(shown);
  const qty = typed > 0 && price > 0 ? (mode === 'money' ? gramsFor(typed, price) : typed) : 0;

  const press = (char) => {
    setText((old) => (fresh ? char : old + char));
    setFresh(false);
    setError('');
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
      description={`Rs. ${amount(ownPrice)} ${perUnit(item.unit)}`}
      onClose={onClose}
      onCloseAutoFocus={returnFocus}
      className="w-[760px]"
    >
      <form onSubmit={submit} className="grid grid-cols-[minmax(0,1fr)_280px] items-start gap-5">
        <div className="space-y-3">
          {byWeight && (
            <Segmented
              label="Enter by"
              value={mode}
              onChange={(next) => {
                setMode(next);
                setText('');
                setFresh(true);
                input.current.focus();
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
                  value={shown}
                  placeholder={weighing ? '0.000' : '0'}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => {
                    const next = e.target.value;
                    if (fresh && next.startsWith(shown)) return press(next.slice(shown.length));
                    setText(weighing ? weightKeys(text, next) : next);
                    setFresh(false);
                    setError('');
                  }}
                  className="w-full min-w-0 bg-transparent text-right text-4xl font-bold tabular-nums outline-none"
                />
                {byWeight && <span className="text-muted">{mode === 'money' ? 'Rs.' : 'kg'}</span>}
              </span>
            </label>
          </div>
          <div className="flex justify-between gap-3 rounded-md bg-sunken px-3 py-2">
            {item.code && (
              <span>
                Item code <b className="tabular-nums">{item.code}</b>
              </span>
            )}
            <span className={cn('ml-auto', stock < 0 ? 'text-danger' : isLow(item) && 'text-warn')}>
              {stock < 0 ? 'Stock below zero' : 'In stock'} <b className="tabular-nums">{quantity(Math.abs(stock), item.unit)}</b>
            </span>
          </div>
          {wholesale ? (
            <div>
              <div className="grid grid-cols-2 gap-3">
                <Field label={`Cost price (Rs. ${perUnit(item.unit)})`}>
                  <NumberInput value={centsText(cost)} readOnly tabIndex={-1} className="bg-sunken text-lg font-semibold" />
                </Field>
                <Field label={`Selling price (Rs. ${perUnit(item.unit)})`}>
                  <NumberInput
                    value={priceText}
                    onChange={(e) => {
                      setPriceText(e.target.value);
                      setError('');
                    }}
                    className="text-lg font-semibold"
                  />
                </Field>
              </div>
              {price > 0 && price < cost && <p className="mt-1.5 text-[13px] font-medium text-warn">This is less than the cost price. You lose Rs. {amount(cost - price)} {perUnit(item.unit)}.</p>}
            </div>
          ) : priceText === null ? (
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
        </div>
        <NumPad
          onPress={press}
          onDelete={() => {
            setText(fresh ? '' : text.slice(0, -1));
            setFresh(false);
          }}
        />
      </form>
    </Modal>
  );
}
