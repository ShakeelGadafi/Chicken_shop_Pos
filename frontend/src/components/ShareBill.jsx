import { Copy, MessageCircle } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { billText, whatsAppNumber } from '@/lib/bill';
import { useItems, useSettings } from '@/lib/queries';

/** Sends the bill as text. WhatsApp opens with the message ready, and the person there presses Send. */
export function ShareBill({ bill }) {
  const shop = useSettings().data;
  const items = useItems().data;
  const text = () => billText(bill, shop, items);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text());
      toast.success('Bill copied. Now paste it where you want.');
    } catch {
      toast.error('The bill could not be copied. Try again.');
    }
  };
  const whatsApp = () => window.open(`https://wa.me/${whatsAppNumber(bill.customer?.phone)}?text=${encodeURIComponent(text())}`, '_blank', 'noopener');
  const ready = shop && items;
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
