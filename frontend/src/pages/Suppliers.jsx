import { useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { HistoryButton } from '@/components/History';
import { FormError } from '@/components/LoginCard';
import { Button } from '@/components/ui/button';
import { Checkbox, Field, NumberInput, SearchBox } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { Badge, Cell, ListState, Row, Table } from '@/components/ui/table';
import { api } from '@/lib/api';
import { problem, useForm, useSave, useSuppliers } from '@/lib/queries';

export function SupplierDialog({ supplier, onSaved, onClose }) {
  const form = useForm({
    name: supplier?.name ?? '',
    phone: supplier?.phone ?? '',
    address: supplier?.address ?? '',
    creditDays: String(supplier?.creditDays ?? 30),
    supplies: supplier?.supplies ?? '',
    isActive: supplier?.isActive ?? true,
  });
  const { values } = form;
  const { save, busy, error } = useSave(async () => {
    if (!/^\d{1,3}$/.test(values.creditDays)) throw problem('Enter the number of days to pay, like 30. Use 0 if you pay when the goods come.');
    const body = { ...values, creditDays: Number(values.creditDays) };
    const saved = (supplier ? await api.put(`/suppliers/${supplier.id}`, body) : await api.post('/suppliers', body)).data;
    toast.success(`${saved.name} saved`);
    await onSaved(saved);
  });
  return (
    <Modal title={supplier ? 'Edit supplier' : 'Add supplier'} description="Who you buy from, and how long you get to pay" busy={busy} onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
        className="space-y-3"
      >
        <div className="grid grid-cols-2 gap-3">
          <Field label="Name">
            <Input {...form.text('name')} maxLength={120} autoFocus required />
          </Field>
          <Field label="Phone">
            <Input {...form.text('phone')} maxLength={40} />
          </Field>
          <Field label="Address" className="col-span-2">
            <Input {...form.text('address')} maxLength={200} />
          </Field>
          <Field label="Pay within (days)">
            <NumberInput {...form.text('creditDays')} inputMode="numeric" required />
          </Field>
          <Field label="What they supply">
            <Input {...form.text('supplies')} maxLength={200} />
          </Field>
        </div>
        <Checkbox {...form.tick('isActive')} label="Active" hint="Untick if you no longer buy from them" />
        <FormError>{error}</FormError>
        <div className="flex gap-2">
          <Button variant="outline" size="lg" className="w-28" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <HistoryButton record="supplier" id={supplier?.id} name={supplier?.name} />
          <Button type="submit" size="lg" className="flex-1" disabled={busy}>
            Save supplier
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function Suppliers() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const suppliers = useSuppliers();
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState(null); // a supplier or 'new'
  const text = query.trim().toLowerCase();
  const shown = (suppliers.data ?? []).filter((s) => `${s.name} ${s.phone} ${s.supplies}`.toLowerCase().includes(text));

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-3 border-b border-line p-3">
        <SearchBox label="Name, phone or what they supply" value={query} onChange={(e) => setQuery(e.target.value)} className="w-80" />
        <Button variant="outline" className="ml-auto" onClick={() => navigate('/suppliers/opening')}>
          Old debts
        </Button>
        <Button onClick={() => setEditing('new')}>
          <Plus size={16} aria-hidden />
          Add supplier
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        <ListState query={suppliers} isEmpty={!shown.length} empty={text ? 'No supplier matches.' : 'No suppliers yet. Press Add supplier.'}>
          <Table columns={[{ label: 'Supplier' }, { label: 'Supplies' }, { label: 'Address' }, { label: 'Pay within', right: true }, { label: '' }]}>
            {shown.map((s) => (
              <Row key={s.id} onOpen={() => setEditing(s)}>
                <Cell>
                  <button type="button" className="text-left font-semibold">
                    {s.name}
                  </button>
                  <span className="block text-xs text-muted">{s.phone}</span>
                </Cell>
                <Cell>{s.supplies}</Cell>
                <Cell>{s.address}</Cell>
                <Cell right>{s.creditDays ? `${s.creditDays} days` : 'When it comes'}</Cell>
                <Cell>{!s.isActive && <Badge>Not active</Badge>}</Cell>
              </Row>
            ))}
          </Table>
        </ListState>
      </div>
      {editing && (
        <SupplierDialog
          supplier={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            await queryClient.invalidateQueries({ queryKey: ['suppliers'] });
            setEditing(null);
          }}
        />
      )}
    </div>
  );
}
