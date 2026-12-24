import { Plus } from 'lucide-react';
import { useState } from 'react';
import { ItemPhoto } from '@/components/ItemPhoto';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

/** Type a name or scan a barcode; Enter adds the first match. */
export function ItemPicker({ items, onPick }) {
  const [query, setQuery] = useState('');
  const text = query.trim().toLowerCase();
  const exact = items.find((i) => i.barcode === query.trim());
  const shown = !text ? [] : exact ? [exact] : items.filter((i) => i.name.toLowerCase().includes(text)).slice(0, 6);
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
        placeholder="Add an item: type a name or scan a barcode"
        autoComplete="off"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return;
          e.preventDefault();
          if (shown[0]) pick(shown[0]);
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
          {!shown.length && <li className="px-3 py-2 text-muted">No item matches.</li>}
        </ul>
      )}
    </div>
  );
}
