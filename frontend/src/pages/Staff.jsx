import { useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { HistoryButton } from '@/components/History';
import { FormError } from '@/components/LoginCard';
import { Button } from '@/components/ui/button';
import { Checkbox, Field, Form, NumberInput, Segmented } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { Badge, Cell, ListState, Row, Table } from '@/components/ui/table';
import { api } from '@/lib/api';
import { CASHIER, hasPage, PAGES, setPage } from '@/lib/permissions';
import { useCheck, useForm, useSave, useStaff } from '@/lib/queries';
import { staffForm } from '@/lib/schemas';
import { cn, formatDate, formatTime } from '@/lib/utils';

function PageCard({ page, values, onChange }) {
  const on = hasPage(values, page.key);
  const toggle = (action, ticked) =>
    onChange({ permissions: ticked ? [...values.permissions, action] : values.permissions.filter((p) => p !== action) });
  return (
    <section className={cn('rounded-lg border p-3.5 transition-colors', on ? 'border-primary bg-primary-tint/40' : 'border-line')}>
      <Checkbox
        label={<span className="font-bold">{page.label}</span>}
        hint={page.hint}
        checked={on}
        onChange={(e) => onChange(setPage(values, page.key, e.target.checked))}
      />
      {on && page.actions.length > 0 && (
        <div className="mt-3 space-y-2 border-t border-line pt-3 pl-6.5 text-[13px]">
          {page.actions.map(([action, label]) => (
            <Checkbox key={action} label={label} checked={values.permissions.includes(action)} onChange={(e) => toggle(action, e.target.checked)} />
          ))}
        </div>
      )}
    </section>
  );
}

function StaffDialog({ user, onSaved, onClose }) {
  const form = useForm({
    name: user?.name ?? '',
    role: user?.role ?? 'CASHIER',
    pages: user?.pages ?? CASHIER.pages,
    permissions: user?.permissions ?? CASHIER.permissions,
    discountLimitPct: user ? String(Number(user.discountLimitPct)) : '2',
    isActive: user?.isActive ?? true,
    pin: '',
  });
  const { values } = form;
  const isOwner = values.role === 'OWNER';
  const givesDiscount = !isOwner && values.permissions.includes('billing.discount');

  const { check, errors } = useCheck(staffForm, { ...values, isNew: !user, givesDiscount, opensPage: isOwner || PAGES.some((p) => hasPage(values, p.key)) });
  const { save, busy, error, setError } = useSave(async () => {
    check();
    const body = { ...values, pin: values.pin || undefined };
    const { data } = user ? await api.put(`/users/${user.id}`, body) : await api.post('/users', body);
    toast.success(`${data.name} saved`);
    await onSaved();
  });

  return (
    <Modal
      title={user ? 'Edit staff' : 'Add staff'}
      description="Choose the pages they can open, and what they can do there"
      busy={busy}
      onClose={onClose}
      className="w-[860px]"
    >
      <Form onSave={save} setError={setError} className="space-y-4">
        <div className="grid grid-cols-3 gap-3">
          <Field label="Name" error={errors.name}>
            <Input {...form.text('name')} maxLength={60} autoComplete="off" autoFocus={!user} required />
          </Field>
          <Field label={user ? 'New PIN' : '4-digit PIN'} hint={user ? 'Leave empty to keep the present PIN' : 'They log in with this, so it must be only theirs'} error={errors.pin}>
            <Input {...form.text('pin')} type="password" inputMode="numeric" maxLength={4} autoComplete="new-password" required={!user} />
          </Field>
          <div className="space-y-1.5">
            <span className="star block text-[13px] font-medium">Type</span>
            <Segmented
              label="Type"
              value={values.role}
              // An owner has every permission stored, so staff start from the usual set again.
              onChange={(role) => form.set(role === 'CASHIER' ? { role, ...CASHIER } : { role })}
              options={[
                ['CASHIER', 'Staff'],
                ['OWNER', 'Owner'],
              ]}
            />
          </div>
        </div>

        {isOwner ? (
          <p className="rounded-md bg-warn-tint p-3 text-[13px] text-warn">
            An owner opens every page, manages staff, sees the history, and their PIN allows blocked actions. Give this only to someone you trust fully.
          </p>
        ) : (
          <>
            <div className="grid grid-cols-3 items-start gap-3">
              {[PAGES.slice(0, 3), PAGES.slice(3, 6), PAGES.slice(6)].map((column) => (
                <div key={column[0].key} className="space-y-3">
                  {column.map((page) => (
                    <PageCard key={page.key} page={page} values={values} onChange={form.set} />
                  ))}
                </div>
              ))}
            </div>
            <p className="text-[13px] text-muted">
              A page that is not ticked is closed to them. Inside a page, anything not ticked asks for the owner PIN. Settings, staff and history are always for the owner only.
            </p>
            {givesDiscount && (
              <Field label="Largest discount they can give (%)" className="w-60" error={errors.discountLimitPct}>
                <NumberInput {...form.text('discountLimitPct')} required />
              </Field>
            )}
          </>
        )}
        {user && <Checkbox {...form.tick('isActive')} label="Can log in" hint="Untick when they leave. Their bills and history stay." />}

        <FormError>{error}</FormError>
        <div className="flex gap-2">
          <Button variant="outline" size="lg" className="w-28" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <HistoryButton record="user" id={user?.id} name={user?.name} />
          <Button type="submit" size="lg" className="flex-1" disabled={busy}>
            Save
          </Button>
        </div>
      </Form>
    </Modal>
  );
}

export function Staff() {
  const queryClient = useQueryClient();
  const staff = useStaff();
  const [editing, setEditing] = useState(null); // a person or 'new'
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-3 border-b border-line p-3">
        <p className="text-[13px] text-muted">Only the owner can see this page</p>
        <Button className="ml-auto" onClick={() => setEditing('new')}>
          <Plus size={16} aria-hidden />
          Add staff
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        <ListState query={staff}>
          <Table columns={[{ label: 'Name' }, { label: 'Type' }, { label: 'Can open' }, { label: 'Last login' }, { label: '' }]}>
            {staff.data?.map((u) => (
              <Row key={u.id} onOpen={() => setEditing(u)}>
                <Cell>
                  <button type="button" className="text-left font-semibold">
                    {u.name}
                  </button>
                </Cell>
                <Cell>
                  <Badge tone={u.role === 'OWNER' ? 'blue' : 'plain'}>{u.role === 'OWNER' ? 'Owner' : 'Staff'}</Badge>
                </Cell>
                <Cell>
                  {u.role === 'OWNER'
                    ? 'Everything'
                    : PAGES.filter((p) => hasPage(u, p.key))
                        .map((p) => p.label)
                        .join(', ')}
                </Cell>
                <Cell className="whitespace-nowrap">{u.lastLoginAt ? `${formatDate(u.lastLoginAt)}, ${formatTime(u.lastLoginAt)}` : 'Not yet'}</Cell>
                <Cell>{!u.isActive && <Badge>Can&apos;t log in</Badge>}</Cell>
              </Row>
            ))}
          </Table>
        </ListState>
      </div>
      {editing && (
        <StaffDialog
          user={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            await queryClient.invalidateQueries({ queryKey: ['staff'] });
            setEditing(null);
          }}
        />
      )}
    </div>
  );
}
