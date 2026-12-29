import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { connect } from '@/lib/api';
import { cents, rs } from '@/lib/money';
import { cn } from '@/lib/utils';

const Line = ({ label, value, className }) => (
  <p className={cn('flex justify-between gap-4 py-1', className)}>
    <span>{label}</span>
    <span className="tabular-nums">{rs(value)}</span>
  </p>
);

/** Opens by itself whenever cash is to leave the drawer and there is not enough in it. */
export function OwnerCashDialog() {
  const [request, setRequest] = useState(null); // { inDrawer, amount, short, resolve }

  useEffect(() => {
    connect({ askOwnerCash: (figures) => new Promise((resolve) => setRequest({ ...figures, resolve })) });
    return () => connect({ askOwnerCash: async () => null });
  }, []);

  if (!request) return null;
  const finish = (cash) => {
    request.resolve(cash);
    setRequest(null);
  };
  const inDrawer = cents(request.inDrawer);
  return (
    <Modal title="Not enough cash in the drawer" description="Ask the owner for cash" onClose={() => finish(null)} className="w-[440px]">
      <div className="rounded-lg bg-sunken px-4 py-2">
        <Line label="You want to pay" value={cents(request.amount)} />
        <Line label="Cash in the drawer" value={Math.max(0, inDrawer)} />
        {inDrawer < 0 && <Line label="Missing from before" value={-inDrawer} className="text-danger" />}
        <Line label="Owner must put in" value={cents(request.short)} className="mt-1 border-t border-line pt-2 text-lg font-bold" />
      </div>
      <p className="my-4 text-[13px] text-muted">Put the cash in the drawer first. Then press the blue button. It is saved as the owner&apos;s cash.</p>
      <div className="flex gap-2">
        <Button variant="outline" size="lg" className="w-28" onClick={() => finish(null)}>
          Back
        </Button>
        <Button size="lg" className="flex-1" onClick={() => finish(request.short)}>
          Owner put in {rs(cents(request.short))}
        </Button>
      </div>
    </Modal>
  );
}
