import { Lock, X } from 'lucide-react';
import { Dialog } from 'radix-ui';
import { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/auth/AuthContext';
import { FormError } from '@/components/LoginCard';
import { PinPad } from '@/components/PinPad';
import { Button } from '@/components/ui/button';
import { api, connect } from '@/lib/api';
import { errorMessage } from '@/lib/utils';

/** Opens by itself whenever the backend answers "this needs the owner PIN". */
export function OwnerPinDialog() {
  const { user } = useAuth();
  const content = useRef(null);
  const [request, setRequest] = useState(null); // { actions, summary, resolve }
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    connect({
      askOwnerPin: ({ actions, summary }) =>
        new Promise((resolve) => {
          setPin('');
          setError('');
          setRequest({ actions, summary, resolve });
        }),
    });
    return () => connect({ askOwnerPin: async () => null });
  }, []);

  const finish = (overrideToken) => {
    request.resolve(overrideToken);
    setRequest(null);
  };

  const allow = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const { data } = await api.post('/auth/override', { actions: request.actions, pin });
      finish(data.overrideToken);
    } catch (err) {
      setPin('');
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog.Root open={Boolean(request)} onOpenChange={(open) => !open && !busy && finish(null)}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-black/45" />
        <Dialog.Content
          ref={content}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            content.current.focus();
          }}
          className="fixed top-1/2 left-1/2 max-h-full w-[440px] max-w-[calc(100vw-2rem)] -translate-1/2 overflow-y-auto animate-enter rounded-xl bg-surface p-5 shadow-xl outline-none"
        >
          <div className="flex items-start gap-3">
            <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-primary-tint text-primary">
              <Lock size={20} aria-hidden />
            </span>
            <div className="flex-1">
              <Dialog.Title className="text-lg font-bold">Owner PIN needed</Dialog.Title>
              <Dialog.Description className="text-[13px] text-muted">{user.name} is not allowed to do this</Dialog.Description>
            </div>
            <Dialog.Close data-skip-pin aria-label="Close" className="grid size-9 place-items-center rounded-md border border-line hover:bg-sunken">
              <X size={16} aria-hidden />
            </Dialog.Close>
          </div>
          <p className="mt-4 max-h-32 overflow-y-auto rounded-lg bg-sunken px-4 py-3 font-semibold">{request?.summary}</p>
          <PinPad value={pin} onChange={setPin} onSubmit={allow} />
          <div className="py-2">
            <FormError>{error}</FormError>
          </div>
          <p className="mb-4 text-[13px] text-muted">
            Allows this once only. {user.name} stays logged in. Saved in the activity log.
          </p>
          <div className="flex gap-2">
            <Dialog.Close asChild>
              <Button data-skip-pin variant="outline" size="lg" className="w-28">
                Back
              </Button>
            </Dialog.Close>
            <Button size="lg" className="flex-1" disabled={pin.length < 4 || busy} onClick={allow}>
              Allow once
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
