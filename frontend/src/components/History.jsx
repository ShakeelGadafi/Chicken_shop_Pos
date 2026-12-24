import { useInfiniteQuery } from '@tanstack/react-query';
import { ChevronRight, History as HistoryIcon } from 'lucide-react';
import { useState } from 'react';
import { useAuth } from '@/auth/AuthContext';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { Cell, ListState, Row, Table } from '@/components/ui/table';
import { api } from '@/lib/api';
import { formatDate, formatTime } from '@/lib/utils';

/** What was changed: from, and to. Something new has no "from". */
const Changes = ({ changes }) => {
  const edited = changes.some((c) => c.from);
  return (
    <dl className="mt-2 mb-1 grid max-w-2xl grid-cols-[minmax(120px,200px)_1fr] gap-x-4 gap-y-1 text-[13px]">
      {changes.map((c, i) => (
        <div key={i} className="contents">
          <dt className="text-muted">{c.label}</dt>
          <dd className="break-words">
            {edited && (
              <>
                <span className="text-muted line-through">{c.from || 'Empty'}</span>
                <span className="mx-2 text-muted">to</span>
              </>
            )}
            <span className="font-medium">{c.to || 'Empty'}</span>
          </dd>
        </div>
      ))}
    </dl>
  );
};

/** Newest first. `params` choose which entries, as in GET /activity. */
export function HistoryList({ params, empty, open = false }) {
  const log = useInfiniteQuery({
    queryKey: ['activity', params],
    queryFn: async ({ pageParam }) => (await api.get('/activity', { params: { ...params, before: pageParam } })).data,
    initialPageParam: undefined,
    getNextPageParam: (last) => (last.more ? last.entries.at(-1).id : undefined),
  });
  const entries = log.data?.pages.flatMap((p) => p.entries) ?? [];
  return (
    <ListState query={log} isEmpty={!entries.length} empty={empty}>
      <Table columns={[{ label: 'When' }, { label: 'Who' }, { label: 'What' }]}>
        {entries.map((e) => (
          <Row key={e.id}>
            <Cell className="align-top whitespace-nowrap tabular-nums">
              {formatDate(e.at)}
              <span className="block text-xs text-muted">{formatTime(e.at)}</span>
            </Cell>
            <Cell className="align-top whitespace-nowrap">
              <span className="font-semibold">{e.user}</span>
              {e.allowedBy && <span className="block text-xs text-muted">Allowed by {e.allowedBy}</span>}
            </Cell>
            <Cell className="w-full align-top">
              {e.changes.length ? (
                <details open={open} className="group">
                  <summary className="flex cursor-pointer list-none items-start gap-1.5">
                    <span>{e.summary}</span>
                    <ChevronRight size={16} className="mt-0.5 shrink-0 text-muted transition-transform group-open:rotate-90" aria-hidden />
                  </summary>
                  <Changes changes={e.changes} />
                </details>
              ) : (
                e.summary
              )}
            </Cell>
          </Row>
        ))}
      </Table>
      {log.hasNextPage && (
        <div className="p-4 text-center">
          <Button variant="outline" disabled={log.isFetchingNextPage} onClick={() => log.fetchNextPage()}>
            Show older
          </Button>
        </div>
      )}
    </ListState>
  );
}

/** Opens the history of one record: 'item', 'customer', 'supplier' or 'user'. Only the owner sees it. */
export function HistoryButton({ record, id, name }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  if (user.role !== 'OWNER' || !id) return null;
  return (
    <>
      <Button variant="outline" size="lg" onClick={() => setOpen(true)}>
        <HistoryIcon size={16} aria-hidden />
        History
      </Button>
      {open && (
        <Modal title={`History of ${name}`} description="Who changed it, and what they changed" className="w-[760px]" onClose={() => setOpen(false)}>
          <div className="-mx-5 -mb-5 max-h-[65vh] overflow-y-auto border-t border-line">
            <HistoryList params={{ record, recordId: id }} open empty="No changes yet. Changes made from now on show here." />
          </div>
        </Modal>
      )}
    </>
  );
}
