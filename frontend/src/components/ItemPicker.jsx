import { Plus } from 'lucide-react';
import { useState } from 'react';
import { ItemPhoto } from '@/components/ItemPhoto';
import { Input } from '@/components/ui/input';
import { findExact, isScan, matches } from '@/lib/items';
import { cn } from '@/lib/utils';

/** Type a name or code, or scan a barcode; Enter adds the first match. `onNew` is offered what matches nothing. */
export function ItemPicker({ items, onPick, onNew }) {
  const [query, setQuery] = useState('');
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
        aria-label="Add an item"
        placeholder="Add an item: type a name or code, or scan a barcode"
        autoComplete="off"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return;
          e.preventDefault();
          if (shown[0]) pick(shown[0]);
          else if (onNew && text) addNew();
        }}
        className="h-10 pl-9"
      />
      {text && (
        <ul className="absolute inset-x-0 top-full z-10 mt-1 overflow-hidden rounded-md border border-line bg-surface shadow-lg">
          {shown.map((i, n) => (
            <li key={i.id}>
              <button type="button" onClick={() => pick(i)} className={cn('flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-sunken', n === 0 && 'bg-primary-tint')}>
                <ItemPhoto item={i} className="size-7 rounded" iconSize={14} />
                {i.name}
              </button>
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
