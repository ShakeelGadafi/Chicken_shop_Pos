import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { errorMessage, formatDate, formatTime } from '@/lib/utils';

export function ActivityLog() {
  const log = useQuery({
    queryKey: ['activity'],
    queryFn: async () => (await api.get('/activity')).data,
    // Each load may use up an owner PIN, so never reload behind the user's back.
    staleTime: Infinity,
    gcTime: 0,
  });

  return (
    <div className="p-6">
      <h2 className="mb-4 text-base font-bold">Activity log</h2>
      {log.isPending && <p className="text-muted">Loading.</p>}
      {log.error && (
        <div className="space-y-3">
          <p role="alert">{errorMessage(log.error)}</p>
          <Button variant="outline" onClick={() => log.refetch()}>
            Try again
          </Button>
        </div>
      )}
      {log.data?.length === 0 && <p className="text-muted">Nothing here yet. Cancelled bills, price changes and owner PIN use will show here.</p>}
      {log.data?.length > 0 && (
        <table className="w-full text-left">
          <thead className="bg-sunken text-[13px] text-muted">
            <tr>
              {['When', 'Who', 'What', 'Allowed by'].map((heading) => (
                <th key={heading} scope="col" className="px-3 py-2 font-medium">
                  {heading}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {log.data.map((row) => (
              <tr key={row.id} className="border-b border-line">
                <td className="px-3 py-2.5 whitespace-nowrap tabular-nums">
                  {formatDate(row.at)}, {formatTime(row.at)}
                </td>
                <td className="px-3 py-2.5">{row.user}</td>
                <td className="px-3 py-2.5">{row.summary}</td>
                <td className="px-3 py-2.5">{row.allowedBy ? `${row.allowedBy} (owner PIN)` : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
