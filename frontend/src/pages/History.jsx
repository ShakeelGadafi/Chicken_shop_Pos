import { useState } from 'react';
import { HistoryList } from '@/components/History';
import { Button } from '@/components/ui/button';
import { Field, Select } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { useStaff } from '@/lib/queries';

// The keys must match AREAS in backend/src/logic/history.js.
const AREAS = [
  ['items', 'Items and prices'],
  ['people', 'Customers and suppliers'],
  ['staff', 'Staff, logins and owner PIN'],
  ['bills', 'Bills'],
  ['stock', 'Stock and wastage'],
  ['buying', 'Orders and deliveries'],
  ['money', 'Payments and cash'],
  ['shop', 'Opening, closing and settings'],
];
const ALL = { userId: '', area: '', from: '', to: '' };

export function History() {
  const staff = useStaff();
  const [filter, setFilter] = useState(ALL);
  const bind = (name) => ({ value: filter[name], onChange: (event) => setFilter({ ...filter, [name]: event.target.value }) });
  const params = Object.fromEntries(Object.entries(filter).filter(([, value]) => value));
  const filtered = Object.keys(params).length > 0;

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-end gap-3 border-b border-line p-3">
        <Field label="Who" className="w-44">
          <Select {...bind('userId')}>
            <option value="">Everybody</option>
            {staff.data?.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="What" className="w-60">
          <Select {...bind('area')}>
            <option value="">Everything</option>
            {AREAS.map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="From" className="w-40">
          <Input type="date" {...bind('from')} max={filter.to || undefined} />
        </Field>
        <Field label="To" className="w-40">
          <Input type="date" {...bind('to')} min={filter.from || undefined} />
        </Field>
        {filtered && (
          <Button variant="outline" className="h-11" onClick={() => setFilter(ALL)}>
            Show all
          </Button>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        <HistoryList params={params} empty={filtered ? 'Nothing matches.' : 'Nothing yet. Every change will show here.'} />
      </div>
    </div>
  );
}
