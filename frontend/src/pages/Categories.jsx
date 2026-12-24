import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { FormError } from '@/components/LoginCard';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ListState } from '@/components/ui/table';
import { api } from '@/lib/api';
import { useCategories, useSave } from '@/lib/queries';

export function Categories() {
  const queryClient = useQueryClient();
  const categories = useCategories();
  const [editing, setEditing] = useState(null); // { id, name }
  const [name, setName] = useState('');

  const { save, busy, error } = useSave(async (action) => {
    await action();
    await queryClient.invalidateQueries({ queryKey: ['categories'] });
  });
  const add = async () => {
    await api.post('/categories', { name });
    setName('');
  };
  const rename = async () => {
    await api.put(`/categories/${editing.id}`, { name: editing.name });
    setEditing(null);
  };

  return (
    <div className="max-w-xl space-y-4 p-6">
      <p className="text-muted">Categories are the filter buttons on the billing screen.</p>
      <ListState query={categories} empty="No categories yet. Add the first one below.">
        <ul className="divide-y divide-line rounded-lg border border-line">
          {categories.data?.map((c) => (
            <li key={c.id} className="flex min-h-14 items-center gap-2 px-4 py-2">
              {editing?.id === c.id ? (
                <form
                  className="flex flex-1 gap-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    save(rename);
                  }}
                >
                  <Input
                    aria-label={`New name for ${c.name}`}
                    value={editing.name}
                    onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                    maxLength={40}
                    autoFocus
                    required
                    className="h-9"
                  />
                  <Button type="submit" size="sm" disabled={busy}>
                    Save
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => setEditing(null)}>
                    Cancel
                  </Button>
                </form>
              ) : (
                <>
                  <span className="flex-1 font-semibold">{c.name}</span>
                  <span className="mr-3 text-[13px] text-muted">
                    {c.items} {c.items === 1 ? 'item' : 'items'}
                  </span>
                  <Button variant="outline" size="sm" onClick={() => setEditing({ id: c.id, name: c.name })}>
                    Rename
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy || c.items > 0}
                    title={c.items ? 'Move its items to another category first' : undefined}
                    onClick={() => save(() => api.delete(`/categories/${c.id}`))}
                  >
                    Delete
                  </Button>
                </>
              )}
            </li>
          ))}
        </ul>
      </ListState>
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          save(add);
        }}
      >
        <Input aria-label="New category name" placeholder="New category name" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} required />
        <Button type="submit" className="h-11" disabled={busy}>
          Add category
        </Button>
      </form>
      <FormError>{error}</FormError>
    </div>
  );
}
