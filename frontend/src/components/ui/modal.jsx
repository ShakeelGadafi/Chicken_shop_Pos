import { X } from 'lucide-react';
import { Dialog } from 'radix-ui';
import { cn } from '@/lib/utils';

/** Shown while it is mounted. Esc, the X and a click outside all call onClose. */
export const Modal = ({ title, description, onClose, busy, className, onOpenAutoFocus, onCloseAutoFocus, children }) => (
  <Dialog.Root open onOpenChange={(open) => !open && !busy && onClose()}>
    <Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 bg-black/45" />
      <Dialog.Content
        // An open drop-down takes the Esc for itself.
        onEscapeKeyDown={(event) => document.activeElement?.ariaExpanded === 'true' && event.preventDefault()}
        onOpenAutoFocus={onOpenAutoFocus}
        onCloseAutoFocus={onCloseAutoFocus}
        className={cn(
          'fixed top-1/2 left-1/2 max-h-[calc(100vh-1rem)] w-[480px] max-w-[calc(100vw-2rem)] -translate-1/2 overflow-y-auto animate-enter rounded-xl bg-surface p-5 shadow-xl outline-none',
          className,
        )}
      >
        <header className="mb-4 flex items-start justify-between gap-3">
          <div>
            <Dialog.Title className="text-lg font-bold">{title}</Dialog.Title>
            <Dialog.Description className="text-[13px] text-muted">{description}</Dialog.Description>
          </div>
          <Dialog.Close aria-label="Close" className="grid size-9 shrink-0 place-items-center rounded-md border border-line hover:bg-sunken">
            <X size={16} aria-hidden />
          </Dialog.Close>
        </header>
        {children}
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>
);
