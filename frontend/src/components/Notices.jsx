import { Bell, ChevronRight, CircleAlert, TriangleAlert } from 'lucide-react';
import { Popover } from 'radix-ui';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useNotifications } from '@/lib/queries';
import { cn, errorMessage } from '@/lib/utils';

/** What needs attention, urgent first. Each line opens the page where it can be put right. */
export function NoticeList({ onOpen }) {
  const { data, error } = useNotifications();
  if (!data) return <p className="p-4 text-muted">{error ? errorMessage(error) : 'Loading.'}</p>;
  if (!data.length) return <p className="p-4 text-muted">Nothing needs attention.</p>;
  return (
    <ul className="divide-y divide-line">
      {data.map((n) => {
        const Icon = n.tone === 'red' ? CircleAlert : TriangleAlert;
        return (
          <li key={n.id}>
            <Link to={n.to} state={{ ...n.state, notice: n.id }} onClick={onOpen} className="flex items-center gap-3 px-5 py-3 transition-colors hover:bg-sunken focus-visible:outline-offset-[-2px]">
              <Icon size={18} className={cn('shrink-0', n.tone === 'red' ? 'text-danger' : 'text-warn')} aria-label={n.tone === 'red' ? 'Urgent' : 'Warning'} />
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{n.title}</span>
                <span className="block text-[13px] break-words text-muted">{n.detail}</span>
              </span>
              <ChevronRight size={16} className="shrink-0 text-muted" aria-hidden />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export function NoticeBell() {
  const { data = [], refetch } = useNotifications();
  const [open, setOpen] = useState(false);
  const urgent = data.some((n) => n.tone === 'red');
  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) refetch();
      }}
    >
      <Popover.Trigger aria-label={`${data.length} notifications`} className="relative grid size-10 shrink-0 place-items-center rounded-md border border-line hover:bg-sunken">
        <Bell size={18} aria-hidden />
        {data.length > 0 && (
          <span className={cn('absolute -top-1.5 -right-1.5 min-w-5 rounded-full px-1 text-center text-[11px] leading-5 font-bold text-white', urgent ? 'bg-danger' : 'bg-warn')}>{data.length}</span>
        )}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="end" sideOffset={8} className="z-20 w-[380px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-line bg-surface shadow-lg outline-none">
          <h2 className="border-b border-line px-5 py-3 font-bold">Needs attention</h2>
          <div className="max-h-[60vh] overflow-y-auto">
            <NoticeList onOpen={() => setOpen(false)} />
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
