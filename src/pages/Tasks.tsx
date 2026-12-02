import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Plus } from 'lucide-react';
import { db } from '@/lib/api';
import { clientLabel, daysUntil, fmtDate } from '@/lib/format';
import type { Client } from '@/lib/types';
import { RecordForm } from '@/components/CrudList';
import { Badge, Button, Card, Empty, Input, Modal, PageHeader, Select, Spinner, Tabs, confirmDelete, cx, useAction } from '@/components/ui';

interface Task {
  id: string;
  title: string;
  description: string | null;
  due_date: string | null;
  priority: 'low' | 'medium' | 'high';
  is_completed: number;
  completed_at: string | null;
  client_id: string | null;
  assignee: string | null;
  category: string | null;
}

type Filter = 'open' | 'today' | 'done' | 'all';

export default function Tasks() {
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [clients, setClients] = useState<Client[]>([]);
  const [filter, setFilter] = useState<Filter>('open');
  const [clientFilter, setClientFilter] = useState('');
  const [quick, setQuick] = useState('');
  const [editing, setEditing] = useState<Record<string, any> | null>(null);
  const { busy, run } = useAction();

  const load = async () => setTasks(await db.list<Task>('tasks'));
  useEffect(() => {
    load();
    db.list<Client>('clients').then(setClients);
  }, []);

  const clientName = (id: string | null) => (id ? clientLabel(clients.find((c) => c.id === id)) : null);

  const shown = useMemo(() => {
    return (tasks ?? []).filter((t) => {
      if (clientFilter === '__none' ? t.client_id : clientFilter && t.client_id !== clientFilter) return false;
      if (filter === 'open') return !t.is_completed;
      if (filter === 'done') return !!t.is_completed;
      if (filter === 'today') return !t.is_completed && t.due_date && daysUntil(t.due_date) <= 0;
      return true;
    });
  }, [tasks, filter, clientFilter]);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quick.trim()) return;
    await run(() => db.create('tasks', { title: quick.trim(), priority: 'medium', client_id: clientFilter && clientFilter !== '__none' ? clientFilter : null }));
    setQuick('');
    load();
  };

  const toggle = async (t: Task) => {
    setTasks((x) => x?.map((y) => (y.id === t.id ? { ...y, is_completed: t.is_completed ? 0 : 1 } : y)) ?? null);
    await run(() => db.update('tasks', t.id, { is_completed: t.is_completed ? 0 : 1, completed_at: t.is_completed ? null : new Date().toISOString() }));
  };

  const save = async () => {
    if (!editing?.title?.trim()) return;
    const ok = await run(() => (editing.id ? db.update('tasks', editing.id, editing) : db.create('tasks', editing)), 'Saved');
    if (ok) {
      setEditing(null);
      load();
    }
  };

  const openCount = (tasks ?? []).filter((t) => !t.is_completed).length;
  const lateCount = (tasks ?? []).filter((t) => !t.is_completed && t.due_date && daysUntil(t.due_date) <= 0).length;

  return (
    <div>
      <PageHeader title="Client Tasks" subtitle={`${openCount} open · ${lateCount} due today or late`} actions={<Button icon={<Plus className="h-4 w-4" />} onClick={() => setEditing({ priority: 'medium' })}>New task</Button>} />
      <div className="mb-3 flex flex-col gap-3 md:flex-row md:items-center">
        <Tabs<Filter> value={filter} onChange={setFilter} tabs={[{ value: 'open', label: 'Open' }, { value: 'today', label: 'Due / late' }, { value: 'done', label: 'Done' }, { value: 'all', label: 'All' }]} />
        <Select className="md:ml-auto md:w-60" value={clientFilter} onChange={(e) => setClientFilter(e.target.value)} placeholder="All tasks" options={[{ value: '__none', label: 'Internal (no client)' }, ...clients.map((c) => ({ value: c.id, label: clientLabel(c) }))]} />
      </div>

      <form onSubmit={add} className="mb-3 flex gap-2">
        <Input placeholder="Quick add a task and press Enter…" value={quick} onChange={(e) => setQuick(e.target.value)} />
        <Button type="submit" variant="secondary" disabled={!quick.trim()}>Add</Button>
      </form>

      {!tasks ? <Spinner /> : shown.length === 0 ? (
        <Card><Empty title={filter === 'done' ? 'Nothing completed yet' : 'All clear'} /></Card>
      ) : (
        <Card className="divide-y divide-[#efecf1]">
          {shown.map((t) => {
            const d = t.due_date ? daysUntil(t.due_date) : null;
            return (
              <div key={t.id} className="flex items-start gap-3 px-3 py-3 sm:px-4">
                <button onClick={() => toggle(t)} className={cx('mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border-2 transition', t.is_completed ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-[#cfc4d6] hover:border-brand-500')} aria-label="Toggle done">
                  {!!t.is_completed && <Check className="h-3.5 w-3.5" />}
                </button>
                <button className="min-w-0 flex-1 text-left" onClick={() => setEditing({ ...t })}>
                  <div className={cx('text-sm', t.is_completed ? 'text-ink-faint line-through' : 'text-ink')}>{t.title}</div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-ink-faint">
                    {t.client_id && <Link to={`/clients/${t.client_id}?tab=tasks`} onClick={(e) => e.stopPropagation()} className="hover:text-brand-700 hover:underline">{clientName(t.client_id)}</Link>}
                    {t.assignee && <span>· {t.assignee}</span>}
                    {t.description && <span className="truncate">· {t.description}</span>}
                  </div>
                </button>
                <div className="flex flex-col items-end gap-1">
                  {d !== null && !t.is_completed && <Badge tone={d < 0 ? 'red' : d === 0 ? 'amber' : 'gray'}>{d < 0 ? `${-d}d late` : d === 0 ? 'Today' : fmtDate(t.due_date, 'day')}</Badge>}
                  {t.priority === 'high' && !t.is_completed && <Badge tone="red">High</Badge>}
                </div>
              </div>
            );
          })}
        </Card>
      )}

      <Modal open={!!editing} onClose={() => setEditing(null)} title={editing?.id ? 'Edit task' : 'New task'}
        footer={<>{editing?.id && <Button variant="danger" className="mr-auto" onClick={async () => { if (!confirmDelete('this task')) return; await run(() => db.remove('tasks', editing.id)); setEditing(null); load(); }}>Delete</Button>}<Button variant="secondary" onClick={() => setEditing(null)}>Cancel</Button><Button loading={busy} onClick={save}>Save</Button></>}>
        {editing && (
          <RecordForm
            value={editing}
            onChange={setEditing}
            fields={[
              { key: 'title', label: 'Task', required: true, full: true },
              { key: 'due_date', label: 'Due', type: 'date' },
              { key: 'priority', label: 'Priority', type: 'select', options: [{ value: 'low', label: 'Low' }, { value: 'medium', label: 'Medium' }, { value: 'high', label: 'High' }] },
              { key: 'client_id', label: 'Client', type: 'select', options: clients.map((c) => ({ value: c.id, label: clientLabel(c) })) },
              { key: 'assignee', label: 'Assigned to', options: [{ value: 'Iqam', label: 'Iqam' }, { value: 'Nabeel', label: 'Nabeel' }] },
              { key: 'description', label: 'Details', type: 'textarea' },
            ]}
          />
        )}
      </Modal>
    </div>
  );
}
