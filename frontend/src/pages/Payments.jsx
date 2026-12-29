import { Printer } from 'lucide-react';
import { useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { toast } from 'sonner';
import { ReasonDialog } from '@/components/ReasonDialog';
import { printPayment } from '@/components/Receipt';
import { SupplierReceipt } from '@/components/SupplierReceipt';
import { Button } from '@/components/ui/button';
import { Checkbox, SearchBox } from '@/components/ui/form';
import { Badge, Cell, ListState, Row, Table } from '@/components/ui/table';
import { api } from '@/lib/api';
import { billName } from '@/lib/buying';
import { amount, cents, rs } from '@/lib/money';
import { useBalancesRefresh, useCustomerPayments, useSupplierPayments } from '@/lib/queries';
import { formatDate, formatTime } from '@/lib/utils';

const METHOD = { CASH: 'Cash', CARD: 'Card', BANK: 'Bank', CHEQUE: 'Cheque', PARTY_CHEQUE: 'Customer cheque' };
const KINDS = {
  customer: {
    useList: useCustomerPayments,
    label: 'Customer',
    search: 'Customer or bill no',
    word: 'from',
    drawer: ['Into the drawer', 'Not into the drawer'],
    empty: 'No payments yet. Open a customer and press Take payment.',
    reasons: ['Wrong amount', 'Wrong customer', 'Entered twice'],
    cash: 'The cash is being given back from the drawer now',
    cashHint: 'This was paid on an earlier day, which was already counted. Tick only if money is really leaving the drawer today.',
  },
  supplier: {
    useList: useSupplierPayments,
    label: 'Supplier',
    search: 'Supplier, GRN or cheque no',
    word: 'to',
    drawer: ['From the drawer', 'Not from the drawer'],
    empty: 'No payments yet. Pay a supplier on the Bills to pay tab.',
    reasons: ['Cheque bounced', 'Wrong amount', 'Wrong supplier', 'Entered twice'],
    cash: 'The cash is going back into the drawer now',
    cashHint: 'This was paid on an earlier day, which was already counted. Tick only if the money is really coming back today.',
  },
};

export function Payments({ kind }) {
  const k = KINDS[kind];
  const { day } = useOutletContext();
  const payments = k.useList();
  const refresh = useBalancesRefresh();
  const [query, setQuery] = useState('');
  const [cancelling, setCancelling] = useState(null);
  const [cashMoved, setCashMoved] = useState(false);
  const [receipt, setReceipt] = useState(null);

  const byDrawer = (p) => p.intoDrawer ?? p.fromDrawer;
  const how = (p) => {
    if (p.chequeNo) return [p.chequeOf, `No ${p.chequeNo}`, p.chequeBank, formatDate(p.chequeDate), p.chequePassedAt && 'paid by the bank'].filter(Boolean).join(', ');
    return p.method === 'CASH' ? k.drawer[byDrawer(p) ? 0 : 1] : '';
  };
  const all = payments.data ?? [];
  const text = query.trim().toLowerCase();
  const shown = all.filter((p) => `${p[kind].name} ${p.chequeNo ?? ''} ${p.chequeOf ?? ''} ${p.paidFor.map(billName).join(' ')}`.toLowerCase().includes(text));
  // That day's cash was already counted, so ask if cash is really moving now.
  const asksCash = cancelling && byDrawer(cancelling) && cancelling.dayId !== day.id;

  const partyCheque = cancelling?.method === 'PARTY_CHEQUE';

  const cancel = async (reason) => {
    await api.post(`/${kind}-payments/${cancelling.id}/cancel`, { reason, ...(asksCash && { cashMoved }) });
    toast.success(`Payment of ${rs(cents(cancelling.amount))} ${k.word} ${cancelling[kind].name} cancelled. Its bills are open again.`);
    setCancelling(null);
    await refresh();
  };

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-line p-3">
        <SearchBox label={k.search} value={query} onChange={(e) => setQuery(e.target.value)} className="w-80" />
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        <ListState query={payments} isEmpty={!shown.length} empty={all.length ? 'No payment matches.' : k.empty}>
          <Table columns={[{ label: 'When' }, { label: k.label }, { label: 'Paid for' }, { label: 'Paid by' }, { label: 'Amount', right: true }, { label: '' }]}>
            {shown.map((p) => (
              <Row key={p.id}>
                <Cell>
                  <span className="whitespace-nowrap">{formatDate(p.at)}</span>
                  <span className="block text-xs text-muted">
                    {formatTime(p.at)}, {p.user}
                  </span>
                </Cell>
                <Cell className="font-semibold">{p[kind].name}</Cell>
                <Cell className="text-[13px]">{p.paidFor.map(billName).join(', ')}</Cell>
                <Cell>
                  {METHOD[p.method]}
                  <span className="block text-xs text-muted">{how(p)}</span>
                </Cell>
                <Cell right className="font-semibold">
                  {amount(cents(p.amount))}
                </Cell>
                <Cell>
                  {p.status === 'CANCELLED' ? (
                    <>
                      <Badge tone="red">Cancelled</Badge>
                      <span className="block text-xs text-muted">{p.cancelReason}</span>
                    </>
                  ) : (
                    <div className="flex gap-2">
                      {kind === 'supplier' && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setReceipt({ copy: true, payments: all.filter((x) => x.status === 'ACTIVE' && (x.id === p.id || (p.splitId && x.splitId === p.splitId))).reverse() })}
                        >
                          Receipt
                        </Button>
                      )}
                      {kind === 'customer' && (
                        <Button variant="outline" size="sm" aria-label="Print the receipt again" onClick={() => printPayment(p, { copy: true })}>
                          <Printer size={14} aria-hidden />
                        </Button>
                      )}
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setCashMoved(false);
                          setCancelling(p);
                        }}
                      >
                        Cancel
                      </Button>
                    </div>
                  )}
                </Cell>
              </Row>
            ))}
          </Table>
        </ListState>
      </div>
      {receipt && <SupplierReceipt receipt={receipt} onClose={() => setReceipt(null)} />}
      {cancelling && (
        <ReasonDialog
          title="Cancel this payment?"
          description={`${rs(cents(cancelling.amount))} ${k.word} ${cancelling[kind].name}. The bills it paid become unpaid again.${partyCheque ? ' The cheque is with us again. If the bank returned it, do not cancel here: go to Customers, Cheques.' : ''}`}
          confirm="Cancel payment"
          suggestions={partyCheque ? ['Supplier gave the cheque back', 'Wrong cheque', 'Wrong supplier'] : k.reasons}
          onConfirm={cancel}
          onClose={() => setCancelling(null)}
        >
          {asksCash && <Checkbox checked={cashMoved} onChange={(e) => setCashMoved(e.target.checked)} label={k.cash} hint={k.cashHint} />}
        </ReasonDialog>
      )}
    </div>
  );
}
