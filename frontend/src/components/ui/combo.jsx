import { ChevronDown, Plus } from 'lucide-react';
import { useId, useState } from 'react';
import { Input } from '@/components/ui/input';
import { sameText, similar } from '@/lib/items';
import { cn } from '@/lib/utils';

/** A box with a drop-down: typing shows only what fits, and a name that is not there yet can be added. */
export function Combo({ label, value, options, onChange, onAdd, ...props }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState(false); // before typing, the whole list shows
  const [active, setActive] = useState(-1);

  const isNew = typed && value.trim() && !options.some((o) => sameText(o, value));
  const rows = [...(typed ? similar(options, value) : options), ...(isNew ? [null] : [])]; // null is the "Add" row
  const listed = open && rows.length > 0;

  const show = () => {
    setOpen(true);
    setTyped(false);
    setActive(options.findIndex((o) => sameText(o, value)));
  };
  const pick = (row) => {
    setOpen(false);
    if (row === null) onAdd(value.trim());
    else onChange(row);
  };
  const onKeyDown = (event) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step) {
      event.preventDefault();
      if (!listed) return show();
      setActive(active < 0 ? (step > 0 ? 0 : rows.length - 1) : (active + step + rows.length) % rows.length);
    } else if (event.key === 'Enter' && listed && active >= 0) {
      event.preventDefault(); // choose, do not save the form
      pick(rows[active]);
    } else if (event.key === 'Escape') setOpen(false);
  };

  return (
    <span className="relative block">
      <Input
        role="combobox"
        aria-label={label}
        aria-autocomplete="list"
        aria-expanded={listed}
        aria-controls={id}
        aria-activedescendant={listed && active >= 0 ? `${id}-${active}` : undefined}
        autoComplete="off"
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
          setTyped(true);
          setOpen(true);
          setActive(event.target.value.trim() ? 0 : -1);
        }}
        onFocus={(event) => {
          event.target.select();
          show();
        }}
        onClick={() => open || show()}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
        className="pr-8"
        {...props}
      />
      <ChevronDown size={16} aria-hidden className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2" />
      {listed && (
        // Pressing on the list must not take the cursor out of the box, which would close it.
        <ul id={id} role="listbox" aria-label={label} onMouseDown={(event) => event.preventDefault()} className="absolute inset-x-0 top-full z-10 mt-1 max-h-52 overflow-y-auto rounded-md border border-line bg-surface shadow-lg">
          {rows.map((row, i) => (
            <li
              key={row ?? 'add'}
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === active}
              ref={i === active ? (el) => el?.scrollIntoView({ block: 'nearest' }) : undefined}
              onClick={(event) => {
                event.preventDefault(); // or the label around it clicks the box, and the list opens again
                pick(row);
              }}
              className={cn('flex cursor-pointer items-center gap-2 px-3 py-2 hover:bg-sunken', i === active && 'bg-primary-tint', row === null && 'font-semibold text-primary')}
            >
              {row ?? (
                <>
                  <Plus size={16} aria-hidden className="shrink-0" />
                  Add "{value.trim()}"
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </span>
  );
}
