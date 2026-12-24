import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Lock, Plus } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { FormError } from '@/components/LoginCard';
import { Button } from '@/components/ui/button';
import { Checkbox, Field, NumberInput, Segmented } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Badge, ListState } from '@/components/ui/table';
import { api } from '@/lib/api';
import { CASHIER_PRESET, PERMISSION_GROUPS } from '@/lib/permissions';
import { problem, useForm, useSave } from '@/lib/queries';
import { cn, formatDate, formatTime } from '@/lib/utils';

const sameAs = (list, preset) => list.length === preset.length && preset.every((p) => list.includes(p));

function UserForm({ user, onSaved }) {
  const form = useForm({
    name: user?.name ?? '',
    role: user?.role ?? 'CASHIER',
    permissions: user?.permissions ?? CASHIER_PRESET,
    discountLimitPct: user ? String(Number(user.discountLimitPct)) : '2',
    isActive: user?.isActive ?? true,
    pin: '',
  });
  const { values } = form;
  const isOwner = values.role === 'OWNER';
  const toggle = (key, on) =>
    form.set({ permissions: on ? [...values.permissions, key] : values.permissions.filter((p) => p !== key) });

  const { save, busy, error } = useSave(async () => {
    if (values.pin ? !/^\d{4}$/.test(values.pin) : !user) throw problem('Enter a 4-digit PIN.');
    const body = { ...values, pin: values.pin || undefined };
    const { data } = user ? await api.put(`/users/${user.id}`, body) : await api.post('/users', body);
    toast.success(`${data.name} saved`);
    onSaved(data);
  });

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
      className="space-y-4 p-5"
    >
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-bold">{user?.name ?? 'New user'}</h2>
          {user && (
            <p className="text-[13px] text-muted">
              {user.lastLoginAt ? `Last login ${formatDate(user.lastLoginAt)}, ${formatTime(user.lastLoginAt)}` : 'Has not logged in yet'}
            </p>
          )}
        </div>
        <Checkbox {...form.tick('isActive')} label="Active" />
      </div>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Name">
          <Input {...form.text('name')} maxLength={60} required />
        </Field>
        <Field label={user ? 'New PIN' : '4-digit PIN'} hint={user && 'Leave empty to keep the present PIN'}>
          <Input {...form.text('pin')} type="password" inputMode="numeric" maxLength={4} autoComplete="new-password" />
        </Field>
        <Field label="Discount limit (%)">
          <NumberInput {...form.text('discountLimitPct')} disabled={isOwner} required />
        </Field>
      </div>
      <div className="max-w-md">
        <Segmented
          label="Start from"
          value={isOwner ? 'OWNER' : sameAs(values.permissions, CASHIER_PRESET) ? 'CASHIER' : 'CUSTOM'}
          onChange={(choice) =>
            form.set(
              choice === 'OWNER'
                ? { role: 'OWNER' }
                : { role: 'CASHIER', permissions: choice === 'CASHIER' || isOwner ? CASHIER_PRESET : values.permissions },
            )
          }
          options={[
            ['OWNER', 'Owner'],
            ['CASHIER', 'Cashier'],
            ['CUSTOM', 'Custom'],
          ]}
        />
      </div>
      <p className="text-[13px] text-muted">
        {isOwner ? 'The owner can do everything, and their PIN allows blocked actions.' : 'Anything not ticked asks for the owner PIN on the spot.'}
      </p>
      <div className="grid grid-cols-2 gap-3">
        {PERMISSION_GROUPS.map(([title, permissions]) => (
          <section key={title} className="space-y-2.5 rounded-lg border border-line p-4">
            <h3 className="font-bold">{title}</h3>
            {permissions.map(([key, label]) => {
              const on = isOwner || values.permissions.includes(key);
              return (
                <div key={key} className="flex items-start justify-between">
                  <Checkbox label={label} checked={on} disabled={isOwner} onChange={(e) => toggle(key, e.target.checked)} />
                  {!on && <Lock size={14} className="mt-1 text-muted" aria-hidden />}
                </div>
              );
            })}
          </section>
        ))}
      </div>
      <FormError>{error}</FormError>
      <Button type="submit" size="lg" disabled={busy}>
        Save user
      </Button>
    </form>
  );
}

export function Users() {
  const queryClient = useQueryClient();
  const users = useQuery({
    queryKey: ['users'],
    queryFn: async () => (await api.get('/users')).data,
    // Each load may use up an owner PIN, so never reload behind the user's back.
    staleTime: Infinity,
    gcTime: 0,
  });
  const [openId, setOpenId] = useState(null);
  const open = users.data?.find((u) => u.id === openId) ?? (openId === 'new' ? null : users.data?.[0]);

  return (
    <ListState query={users}>
      <div className="flex h-full">
        <section className="w-[300px] shrink-0 border-r border-line">
          <div className="flex items-center justify-between border-b border-line p-3">
            <h2 className="font-bold">Users</h2>
            <Button variant="outline" size="sm" onClick={() => setOpenId('new')}>
              <Plus size={16} aria-hidden />
              Add user
            </Button>
          </div>
          {users.data?.map((u) => (
            <button
              key={u.id}
              type="button"
              aria-pressed={u.id === open?.id}
              onClick={() => setOpenId(u.id)}
              className={cn('flex w-full items-center justify-between border-b border-line px-4 py-3 text-left', u.id === open?.id ? 'bg-primary-tint' : 'hover:bg-sunken')}
            >
              <span className={cn('font-semibold', !u.isActive && 'text-muted')}>{u.name}</span>
              {u.isActive ? <Badge tone={u.role === 'OWNER' ? 'blue' : 'plain'}>{u.role === 'OWNER' ? 'Owner' : 'Cashier'}</Badge> : <Badge>Not active</Badge>}
            </button>
          ))}
        </section>
        <div className="min-w-0 flex-1 overflow-y-auto">
          <UserForm
            key={open?.id ?? 'new'}
            user={open}
            onSaved={(saved) => {
              queryClient.setQueryData(['users'], (old) => (old.some((u) => u.id === saved.id) ? old.map((u) => (u.id === saved.id ? saved : u)) : [...old, saved]));
              setOpenId(saved.id);
            }}
          />
        </div>
      </div>
    </ListState>
  );
}
