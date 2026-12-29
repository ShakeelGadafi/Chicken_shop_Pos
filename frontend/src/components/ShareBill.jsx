import { Copy, MessageCircle } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { billText, statementText, whatsAppNumber } from '@/lib/bill';
import { supplierReceiptText } from '@/lib/buying';
import { useItems, useSettings } from '@/lib/queries';

/** Sends a text to a customer or a supplier. WhatsApp opens with the message ready, and the person there presses Send. */
function Share({ name, phone, text, ready }) {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text());
      toast.success(`${name} copied. Now paste it where you want.`);
    } catch {
      toast.error('It could not be copied. Try again.');
    }
  };
  const whatsApp = () => window.open(`https://wa.me/${whatsAppNumber(phone)}?text=${encodeURIComponent(text())}`, '_blank', 'noopener');
  return (
    <div className="flex gap-2">
      <Button variant="outline" size="lg" className="flex-1 px-2" onClick={whatsApp} disabled={!ready}>
        <MessageCircle size={16} aria-hidden /> WhatsApp
      </Button>
      <Button variant="outline" size="lg" className="flex-1 px-2" onClick={copy} disabled={!ready}>
        <Copy size={16} aria-hidden /> Copy text
      </Button>
    </div>
  );
}

export function ShareBill({ bill }) {
  const shop = useSettings().data;
  const items = useItems().data;
  return <Share name="Bill" phone={bill.customer?.phone} text={() => billText(bill, shop, items)} ready={shop && items} />;
}

export function ShareSupplierPayment({ receipt }) {
  const shop = useSettings().data;
  return <Share name="Receipt" phone={receipt.payments[0].supplier.phone} text={() => supplierReceiptText(receipt, shop)} ready={shop} />;
}

export function ShareStatement({ statement, ready }) {
  const shop = useSettings().data;
  return <Share name="Statement" phone={statement.customer.phone} text={() => statementText(statement, shop)} ready={shop && ready} />;
}
