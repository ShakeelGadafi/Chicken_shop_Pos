import { useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { FormError } from '@/components/LoginCard';
import { Button } from '@/components/ui/button';
import { Field, Form } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { Cell, ListState, Row, Table } from '@/components/ui/table';
import { api } from '@/lib/api';
import { useCategories, useCheck, useForm, useSave } from '@/lib/queries';
import { categoryForm } from '@/lib/schemas';

function CategoryDialog({ category, onSaved, onClose }) {
  const form = useForm({ name: category?.name ?? '' });
  const { check, errors } = useCheck(categoryForm, form.values);
  const { save, busy, error, setError } = useSave(async () => {
    check();
    const { data } = category ? await api.put(`/categories/${category.id}`, form.values) : await api.post('/categories', form.values);
    toast.success(`${data.name} saved`);
    await onSaved();
  });
  return (
    <Modal
      title={category ? 'Rename category' : 'Add category'}
      description={category ? 'Its items stay in it' : 'It becomes a filter button on the billing screen once it has items'}
      busy={busy}
      onClose={onClose}
      className="w-[420px]"
    >
      <Form onSave={save} setError={setError} className="space-y-3">
        <Field label="Name" error={errors.name}>
          <Input {...form.text('name')} maxLength={40} autoComplete="off" autoFocus required />
        </Field>
        <FormError>{error}</FormError>
        <div className="flex gap-2">
          <Button variant="outline" size="lg" className="w-28" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" size="lg" className="flex-1" disabled={busy}>
            Save category
          </Button>
        </div>
      </Form>
    </Modal>
  );
}

export function Categories() {
  const queryClient = useQueryClient();
  const categories = useCategories();
  const [editing, setEditing] = useState(null); // a category or 'new'
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['categories'] });
  const { save: remove, busy, error } = useSave(async (id) => {
    await api.delete(`/categories/${id}`);
    await refresh();
  });

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-3 border-b border-line p-3">
        <p className="text-[13px] text-muted">Categories are the filter buttons on the billing screen</p>
        <Button className="ml-auto" onClick={() => setEditing('new')}>
          <Plus size={16} aria-hidden />
          Add category
        </Button>
      </div>
      {error && (
        <div className="px-4 pt-3">
          <FormError>{error}</FormError>
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-auto">
        <ListState query={categories} empty="No categories yet. Press Add category.">
          <Table columns={[{ label: 'Category' }, { label: 'Items', right: true }, { label: '' }]}>
            {categories.data?.map((c) => (
              <Row key={c.id}>
                <Cell className="font-semibold">{c.name}</Cell>
                <Cell right>{c.items}</Cell>
                <Cell>
                  <span className="flex justify-end gap-2">
                    <Button variant="outline" size="sm" onClick={() => setEditing(c)}>
                      Rename
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busy || c.items > 0}
                      title={c.items ? 'Move its items to another category first' : undefined}
                      onClick={() => remove(c.id)}
                    >
                      Delete
                    </Button>
                  </span>
                </Cell>
              </Row>
            ))}
          </Table>
        </ListState>
      </div>
      {editing && (
        <CategoryDialog
          category={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            await refresh();
            setEditing(null);
          }}
        />
      )}
    </div>
  );
}
