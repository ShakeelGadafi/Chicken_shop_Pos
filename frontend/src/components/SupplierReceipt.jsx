import { printSupplierPayment } from '@/components/Receipt';
import { ShareSupplierPayment } from '@/components/ShareBill';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { supplierReceipt } from '@/lib/buying';
import { cn } from '@/lib/utils';

/** The receipt of a payment to a supplier, to print or to send. `receipt` is { payments, owesNow, copy }. */
export function SupplierReceipt({ receipt, onClose }) {
  return (
    <Modal title={receipt.copy ? 'Receipt' : 'Payment saved'} description={receipt.payments[0].supplier.name} onClose={onClose} className="w-[440px]">
      <div className="space-y-3">
        <div className="max-h-[50vh] divide-y divide-line overflow-y-auto border-y border-line">
          {supplierReceipt(receipt).map((group, i) => (
            <div key={i} className="py-2">
              {group.map(([label, value, strong], n) => (
                <p key={n} className={cn('flex justify-between gap-4', strong && 'text-base font-bold', value === undefined && 'font-semibold')}>
                  <span>{label}</span>
                  <span className="text-right tabular-nums">{value}</span>
                </p>
              ))}
            </div>
          ))}
        </div>
        <ShareSupplierPayment receipt={receipt} />
        <div className="flex gap-2">
          <Button variant="outline" size="lg" className="w-28" onClick={onClose}>
            Close
          </Button>
          <Button size="lg" className="flex-1" onClick={() => printSupplierPayment(receipt)}>
            Print receipt
          </Button>
        </div>
      </div>
    </Modal>
  );
}
