import { useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { db } from '@/lib/api';
import { clientLabel } from '@/lib/format';
import type { Client } from '@/lib/types';
import { Button, Modal, useAction } from './ui';

/** Activate / deactivate a client, with a confirmation that explains what changes. */
export function ClientStatusButton({ client, onChanged, size = 'md' }: { client: Client; onChanged: () => void; size?: 'sm' | 'md' }) {
  const [open, setOpen] = useState(false);
  const { busy, run } = useAction();
  const active = client.client_status === 'active';

  const save = async () => {
    const ok = await run(() => db.update('clients', client.id, { client_status: active ? 'inactive' : 'active' }), active ? 'Client deactivated' : 'Client activated');
    if (ok) {
      setOpen(false);
      onChanged();
    }
  };

  return (
    <>
      <Button size={size} variant="secondary" className={active ? 'text-ink-soft' : 'text-emerald-700'} icon={active ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />} onClick={() => setOpen(true)}>
        {active ? 'Deactivate' : 'Activate'}
      </Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        size="sm"
        title={`${active ? 'Deactivate' : 'Activate'} ${clientLabel(client)}?`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
            <Button loading={busy} onClick={save}>{active ? 'Deactivate client' : 'Activate client'}</Button>
          </>
        }
      >
        <p className="text-sm text-ink-soft">
          {active
            ? 'Their payments leave the dashboard and the amounts to collect, and no new monthly dues or invoices are created. Nothing is deleted, and you can activate them again at any time.'
            : 'Any unpaid payments show again, and recurring services are billed from this month. The months they were inactive are not billed.'}
        </p>
      </Modal>
    </>
  );
}
