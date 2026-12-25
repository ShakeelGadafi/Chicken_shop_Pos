import { Plus } from 'lucide-react';
import { useId, useState } from 'react';
import { ItemPhoto } from '@/components/ItemPhoto';
import { Input } from '@/components/ui/input';
import { findExact, isScan, matches } from '@/lib/items';
import { cn } from '@/lib/utils';

/** Type a name or code, or scan a barcode; the arrow keys go up and down, and Enter adds the marked one. `onNew` is offered what matches nothing. */
export function ItemPicker({ items, onPick, onNew }) {
  const id = useId();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0); // the marked row
  const text = query.trim().toLowerCase();
  const exact = findExact(items, query);
  const shown = !text ? [] : exact ? [exact] : items.filter((i) => matches(i, text)).slice(0, 6);
  const addNew = () => {
    setQuery('');
    onNew(isScan(query) ? { barcode: query.trim() } : { name: query.trim() });
  };
  const pick = (item) => {
    setQuery('');
    onPick(item);
  };
  return (
    <div className="relative">
      <Plus size={16} aria-hidden className="absolute top-1/2 left-3 -translate-y-1/2 text-muted" />
      <Input
        type="search"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={Boolean(text)}
        aria-controls={id}
        aria-activedescendant={shown.length ? `${id}-${active}` : undefined}
        aria-label="Add an item"
        placeholder="Add an item: type a name or code, or scan a barcode"
        autoComplete="off"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
        }}
        onKeyDown={(e) => {
          const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
          if (step && shown.length) {
            e.preventDefault();
            const next = (active + step + shown.length) % shown.length;
            setActive(next);
            // In a popup the list can be longer than what is seen.
            document.getElementById(`${id}-${next}`)?.scrollIntoView({ block: 'nearest' });
          }
          if (e.key !== 'Enter') return;
          e.preventDefault();
          if (shown[active]) pick(shown[active]);
          else if (onNew && text) addNew();
        }}
        className="h-10 pl-9"
      />
      {text && (
        <ul id={id} role={shown.length ? 'listbox' : undefined} aria-label="Items found" className="absolute inset-x-0 top-full z-10 mt-1 overflow-hidden rounded-md border border-line bg-surface shadow-lg">
          {shown.map((i, n) => (
            <li
              key={i.id}
              id={`${id}-${n}`}
              role="option"
              aria-selected={n === active}
              onMouseMove={() => setActive(n)}
              onClick={() => pick(i)}
              className={cn('flex cursor-pointer items-center gap-3 px-3 py-2', n === active && 'bg-primary-tint')}
            >
              <ItemPhoto item={i} className="size-7 rounded" iconSize={14} />
              {i.name}
            </li>
          ))}
          {!shown.length && !onNew && <li className="px-3 py-2 text-muted">No item matches.</li>}
          {!shown.length && onNew && (
            <li>
              <button type="button" onClick={addNew} className="flex w-full items-center gap-3 bg-primary-tint px-3 py-2 text-left font-semibold text-primary">
                <Plus size={16} aria-hidden />
                Not in the shop yet. Add "{query.trim()}" as a new item
              </button>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
