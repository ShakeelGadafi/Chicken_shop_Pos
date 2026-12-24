import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { FormError } from '@/components/LoginCard';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { ListState } from '@/components/ui/table';
import { api } from '@/lib/api';
import { problem, useBackup, useSave } from '@/lib/queries';
import { formatDate, formatTime } from '@/lib/utils';

function BackupForm({ state }) {
  const queryClient = useQueryClient();
  const [dir, setDir] = useState(state.dir);
  const show = (data) => {
    queryClient.setQueryData(['backup'], data);
    queryClient.invalidateQueries({ queryKey: ['day'] }); // the warning at the top
  };
  const folder = useSave(async () => {
    show((await api.put('/backup', { dir })).data);
    toast.success(dir.trim() ? 'Backup folder saved' : 'Backups are turned off');
  });
  const now = useSave(async () => {
    const { data } = await api.post('/backup');
    show(data);
    if (data.lastError) throw problem('The backup did not work. See the message above.');
    toast.success('Backup done');
  });

  if (!state.available) return <p className="p-6">This copy runs on a hosted server. The database host makes its backups. Backups to a USB drive are set on the shop PC.</p>;
  return (
    <div className="max-w-xl space-y-5 p-6">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          folder.save();
        }}
        className="space-y-3"
      >
        <Field label="Backup folder" hint="Use a USB drive or another disk, not the disk of this PC. The newest 30 backups are kept.">
          <Input value={dir} onChange={(e) => setDir(e.target.value)} placeholder="E:\POS backup" maxLength={200} autoComplete="off" />
        </Field>
        <FormError>{folder.error}</FormError>
        <Button type="submit" disabled={folder.busy || dir === state.dir}>
          Save folder
        </Button>
      </form>
      <section className="space-y-3 rounded-lg border border-line p-4">
        <p>{state.lastAt ? `Last backup: ${formatDate(state.lastAt)} ${formatTime(state.lastAt)}` : 'No backup has been made yet.'}</p>
        {state.lastError && <p className="rounded-md bg-danger-tint p-2.5 text-[13px] break-words text-danger">{state.lastError}</p>}
        <p className="text-[13px] text-muted">A backup is made by itself every time a day is closed.</p>
        <FormError>{now.error}</FormError>
        <Button variant="outline" disabled={!state.dir || now.busy} onClick={() => now.save()}>
          {now.busy ? 'Backing up' : 'Back up now'}
        </Button>
      </section>
    </div>
  );
}

export function BackupSettings() {
  const backup = useBackup();
  return (
    <ListState query={backup} isEmpty={false}>
      <BackupForm state={backup.data} />
    </ListState>
  );
}
