import { ArrowLeft, Plus } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { useAuth } from '@/auth/AuthContext';
import { FormError } from '@/components/LoginCard';
import { Button } from '@/components/ui/button';
import { Chips, Field, NumberInput, Select } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { Cell, ListState, Row, Table } from '@/components/ui/table';
import { api } from '@/lib/api';
import { todayText } from '@/lib/buying';
import { amount, cents, centsText, rs } from '@/lib/money';
import { canOpen } from '@/lib/permissions';
import { isWholesale } from '@/lib/till';
import { problem, useBalancesRefresh, useCustomers, useForm, useOpeningBalances, useSave, useSuppliers } from '@/lib/queries';
import { formatDate } from '@/lib/utils';

function BalanceDialog({ type, balance, parties, onDone, onClose }) {
  const form = useForm({
    partyId: String(balance?.party.id ?? ''),
    amount: balance ? centsText(cents(balance.amount)) : '',
    owedFrom: balance?.owedFrom ?? '',
    note: balance?.note ?? '',
  });
  const { values } = form;
  const [deleting, setDeleting] = useState(false);
  const paid = balance ? cents(balance.paid) : 0;
  const { save, busy, error } = useSave(async (remove) => {
    const path = `/opening-balances/${type}/${balance?.id}`;
    if (remove) {
      await api.delete(path);
      toast.success('Old debt deleted');
      return onDone();
    }
    if (!values.partyId) throw problem(`Choose the ${type}.`);
    if (!(cents(values.amount) > 0)) throw problem('Enter the amount.');
    if (!values.owedFrom) throw problem('Enter the date the debt started.');
    const body = { amount: centsText(cents(values.amount)), owedFrom: values.owedFrom, note: values.note };
    if (balance) await api.put(path, body);
    else await api.post('/opening-balances', { type, partyId: Number(values.partyId), ...body });
    toast.success('Old debt saved');
    await onDone();
  });

  return (
    <Modal
      title={balance ? `Old debt, ${balance.party.name}` : 'Add old debt'}
      description={type === 'customer' ? 'Money the customer had to pay before you used this system. It is not a sale.' : 'Money you had to pay the supplier before you used this system.'}
      busy={busy}
      onClose={onClose}
      className="w-[460px]"
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          save(false);
        }}
        className="space-y-3"
      >
        {!balance && (
          <Field label={type === 'customer' ? 'Customer' : 'Supplier'}>
            <Select {...form.text('partyId')} autoFocus>
              <option value="">Choose the {type}</option>
              {parties.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Amount (Rs.)">
            <NumberInput {...form.text('amount')} />
          </Field>
          <Field label="Debt started on">
            <Input {...form.text('owedFrom')} type="date" max={todayText()} />
          </Field>
        </div>
        <Field label="Note (optional)">
          <Input {...form.text('note')} maxLength={200} autoComplete="off" />
        </Field>
        {paid > 0 && <p className="text-[13px] text-muted">{rs(paid)} was already paid. The amount cannot go below that, and it cannot be deleted.</p>}
        <FormError>{error}</FormError>
        <div className="flex gap-2">
          {balance && paid === 0 && (
            <Button variant={deleting ? 'danger' : 'outline'} size="lg" disabled={busy} onClick={() => (deleting ? save(true) : setDeleting(true))}>
              {deleting ? 'Yes, delete it' : 'Delete'}
            </Button>
          )}
          <Button variant="outline" size="lg" className="ml-auto" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" size="lg" disabled={busy}>
            Save
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function OpeningBalances({ type }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const balances = useOpeningBalances();
  const customers = useCustomers();
  const suppliers = useSuppliers();
  const refresh = useBalancesRefresh();
  const [editing, setEditing] = useState(null); // a balance or 'new'

  const parties = type === 'customer' ? customers.data : suppliers.data?.filter((s) => s.isActive);
  const all = balances.data ?? [];
  const shown = all.filter((b) => b.type === type);

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-3 border-b border-line p-3">
        <Link to={`/${type}s`} aria-label="Back" className="grid size-9 place-items-center rounded-md hover:bg-sunken">
          <ArrowLeft size={18} aria-hidden />
        </Link>
        <h2 className="text-base font-bold">Old debts</h2>
        <Chips
          value={type}
          onChange={(to) => navigate(`/${to}s/opening`)}
          options={[
            ['customer', 'Customers'],
            ['supplier', 'Suppliers'],
          ]
            .filter(([key]) => canOpen(user, `/${key}s`) && !(key === 'supplier' && isWholesale()))
            .map(([key, label]) => [key, label, all.filter((b) => b.type === key).length])}
        />
        <Button className="ml-auto" onClick={() => setEditing('new')} disabled={!balances.data || !parties}>
          <Plus size={16} aria-hidden />
          Add old debt
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        <ListState
          query={balances}
          isEmpty={!shown.length}
          empty={
            type === 'customer'
              ? 'Nothing entered. If a customer had to pay you before you used this system, add it here.'
              : 'Nothing entered. If you had to pay a supplier before you used this system, add it here.'
          }
        >
          <Table columns={[{ label: type === 'customer' ? 'Customer' : 'Supplier' }, { label: 'Started on' }, { label: 'Pay by' }, { label: 'Amount', right: true }, { label: 'Paid', right: true }, { label: 'Note' }]}>
            {shown.map((b) => (
              <Row key={b.id} onOpen={() => setEditing(b)}>
                <Cell>
                  <button type="button" className="text-left font-semibold">
                    {b.party.name}
                  </button>
                </Cell>
                <Cell className="whitespace-nowrap">{formatDate(b.owedFrom)}</Cell>
                <Cell className="whitespace-nowrap">{formatDate(b.dueDate)}</Cell>
                <Cell right className="font-semibold">
                  {amount(cents(b.amount))}
                </Cell>
                <Cell right>{cents(b.paid) > 0 && amount(cents(b.paid))}</Cell>
                <Cell>{b.note}</Cell>
              </Row>
            ))}
          </Table>
        </ListState>
      </div>
      {editing && (
        <BalanceDialog
          type={type}
          balance={editing === 'new' ? null : editing}
          parties={parties}
          onClose={() => setEditing(null)}
          onDone={async () => {
            await refresh();
            setEditing(null);
          }}
        />
      )}
    </div>
  );
}
