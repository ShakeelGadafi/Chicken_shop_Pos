import { Delete } from 'lucide-react';
import { useEffect, useEffectEvent } from 'react';
import { cn } from '@/lib/utils';

const LENGTH = 4;
const key = 'h-14 rounded-md border border-line bg-surface text-xl font-medium transition-colors hover:bg-sunken active:border-primary active:bg-primary-tint';
// Keeps focus where it was, so Enter confirms the PIN instead of pressing the last key again.
const keepFocus = (event) => event.preventDefault();

/** Four dots and a keypad. The keyboard works too: digits, Backspace, Enter. */
export function PinPad({ value, onChange, onSubmit }) {
  const press = (digit) => value.length < LENGTH && onChange(value + digit);

  const onKeyDown = useEffectEvent((event) => {
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    if (event.target.closest?.('input, [data-skip-pin]')) return;
    if (/^\d$/.test(event.key)) press(event.key);
    else if (event.key === 'Backspace') onChange(value.slice(0, -1));
    else if (event.key === 'Enter' && value.length === LENGTH) {
      event.preventDefault();
      if (!event.repeat) onSubmit();
    }
  });
  useEffect(() => {
    const listener = (event) => onKeyDown(event);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  return (
    <>
      <div role="status" aria-label={`${value.length} of ${LENGTH} digits entered`} className="flex justify-center gap-3 py-4">
        {Array.from({ length: LENGTH }, (_, i) => (
          <span key={i} className={cn('size-3.5 rounded-full border-2 transition-colors', i < value.length ? 'border-primary bg-primary' : 'border-muted/50')} />
        ))}
      </div>
      <div className="grid grid-cols-3 gap-2" onMouseDown={keepFocus}>
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
          <button key={digit} type="button" className={key} onClick={() => press(digit)}>
            {digit}
          </button>
        ))}
        <button type="button" className={cn(key, 'text-sm')} onClick={() => onChange('')}>
          Clear
        </button>
        <button type="button" className={key} onClick={() => press('0')}>
          0
        </button>
        <button type="button" aria-label="Delete last digit" className={cn(key, 'grid place-items-center')} onClick={() => onChange(value.slice(0, -1))}>
          <Delete size={20} aria-hidden />
        </button>
      </div>
    </>
  );
}
