import { useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { CalendarDays, Check, Plus, Sparkles, Target, UserRound, X } from 'lucide-react';
import { api, db } from '@/lib/api';
import { daysUntil, fmtDate, rid } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import { useFlip } from '@/lib/motion';
import { CheckMark, Badge, Button, Card, Field, Input, Modal, PageHeader, Select, Spinner, Tabs, Textarea, confirmDelete, cx, useAction } from '@/components/ui';

type Status = 'todo' | 'doing' | 'hold' | 'done';
interface Step { id: string; text: string; done: boolean }
interface Plan { id: string; title: string; details: string | null; outcome: string | null; status: Status; priority: 'low' | 'medium' | 'high'; owner: string | null; due_date: string | null; steps: Step[]; progress: number }

const COLUMNS: { id: Status; label: string; dot: string }[] = [
  { id: 'todo', label: 'To do next', dot: 'bg-brand-500' },
  { id: 'doing', label: 'In progress', dot: 'bg-amber-500' },
  { id: 'hold', label: 'On hold', dot: 'bg-gray-400' },
  { id: 'done', label: 'Done', dot: 'bg-emerald-500' },
];
const RANK = { high: 0, medium: 1, low: 2 };
const progressOf = (p: Pick<Plan, 'status' | 'steps' | 'progress'>) =>
  p.status === 'done' ? 100 : p.steps?.length ? Math.round((p.steps.filter((s) => s.done).length / p.steps.length) * 100) : Number(p.progress) || 0;

export default function PlanBoard() {
  const { data, setData, error, reload } = useApi<Plan[]>('/t/plans');
  const [editing, setEditing] = useState<Partial<Plan> | null>(null);
  const [mobile, setMobile] = useState<Status>('todo');
  const [over, setOver] = useState<Status | null>(null);
  const { run } = useAction();
  const board = useRef<HTMLDivElement>(null);
  useFlip(board, data);

  const patch = async (p: Plan, change: Partial<Plan>) => {
    setData((data ?? []).map((x) => (x.id === p.id ? { ...x, ...change } : x)));
    if (!(await run(() => db.update('plans', p.id, change)))) reload();
  };
  if (!data) return error ? <Card className="p-5 text-sm"><p role="alert" className="mb-3 text-red-600">{error}</p><Button variant="secondary" onClick={reload}>Try again</Button></Card> : <Spinner />;
  const inColumn = (s: Status) => data.filter((p) => p.status === s).sort((a, b) => RANK[a.priority] - RANK[b.priority] || (a.due_date ?? '9').localeCompare(b.due_date ?? '9'));
  const open = data.filter((p) => p.status !== 'done').length;

  return (
    <div>
      <PageHeader title="Plan Board" subtitle={`What we do next, the outcome we expect and how far along it is · ${open} open`} actions={<Button icon={<Plus className="h-4 w-4" />} onClick={() => setEditing({ status: 'todo', priority: 'medium', steps: [], progress: 0 })}>Add plan</Button>} />
      <Tabs<Status> className="mb-4 lg:hidden" value={mobile} onChange={setMobile} tabs={COLUMNS.map((c) => ({ value: c.id, label: `${c.label} ${inColumn(c.id).length}` }))} />
      <div ref={board} className="grid items-start gap-4 lg:grid-cols-2 xl:grid-cols-4">
        {COLUMNS.map((c) => {
          const list = inColumn(c.id);
          return (
            <section
              key={c.id}
              aria-label={c.label}
              onDragOver={(e) => { e.preventDefault(); setOver(c.id); }}
              onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setOver(null)}
              onDrop={(e) => { setOver(null); const p = data.find((x) => x.id === e.dataTransfer.getData('text/plain')); if (p && p.status !== c.id) patch(p, { status: c.id }); }}
              className={cx('min-h-[120px] rounded-xl bg-[#f5f3f6] p-3 lg:block', mobile !== c.id && 'hidden', 'transition-[box-shadow,background-color]', over === c.id && 'bg-brand-50 ring-2 ring-brand-300')}
            >
              <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold"><span className={cx('h-2.5 w-2.5 rounded-full', c.dot)} />{c.label}<span className="text-ink-faint">{list.length}</span></h2>
              <div className="space-y-3">
                {list.map((p) => <PlanCard key={p.id} p={p} onOpen={() => setEditing({ ...p })} onPatch={(ch) => patch(p, ch)} />)}
                {!list.length && <p className="rounded-lg border border-dashed border-[#d9d2de] px-3 py-5 text-center text-xs text-ink-faint">Nothing here</p>}
              </div>
            </section>
          );
        })}
      </div>
      <PlanDialog value={editing} onChange={setEditing} onSaved={() => { setEditing(null); reload(); }} />
    </div>
  );
}

function PlanCard({ p, onOpen, onPatch }: { p: Plan; onOpen: () => void; onPatch: (c: Partial<Plan>) => void }) {
  const pct = progressOf(p);
  const [held, setHeld] = useState(false);
  const [fresh, setFresh] = useState<string | null>(null);
  const late = p.due_date && p.status !== 'done' && daysUntil(p.due_date) < 0;
  return (
    <article draggable data-flip={p.id} onDragStart={(e) => { e.dataTransfer.setData('text/plain', p.id); setHeld(true); }} onDragEnd={() => setHeld(false)} className={cx('card lift p-3 lg:cursor-grab', held && 'opacity-40')}>
      <button onClick={onOpen} className="block w-full text-left">
        <span className="flex items-start justify-between gap-2">
          <span className="font-semibold leading-snug hover:text-brand-700">{p.title}</span>
          {p.priority !== 'medium' && <Badge tone={p.priority === 'high' ? 'red' : 'gray'}>{p.priority === 'high' ? 'High' : 'Low'}</Badge>}
        </span>
        {p.details && <span className="mt-1 line-clamp-3 block text-sm text-ink-soft">{p.details}</span>}
      </button>
      {p.outcome && <p className="mt-2 flex gap-1.5 rounded-lg bg-emerald-50 px-2 py-1.5 text-xs text-emerald-900"><Target className="mt-0.5 h-3.5 w-3.5 shrink-0" /><span><b>Outcome:</b> {p.outcome}</span></p>}
      {p.steps.length > 0 && (
        <ul className="mt-2 space-y-1">
          {p.steps.map((s) => (
            <li key={s.id}>
              <button role="checkbox" aria-checked={s.done} onClick={() => { setFresh(s.done ? null : s.id); onPatch({ steps: p.steps.map((x) => (x.id === s.id ? { ...x, done: !x.done } : x)) }); }} className="flex w-full items-start gap-2 rounded-md py-2 text-left text-sm hover:bg-brand-50 md:py-1">
                <span className="mt-0.5 shrink-0"><CheckMark small checked={s.done} fresh={fresh === s.id} /></span>
                <span className={cx(s.done && 'text-ink-faint line-through')}>{s.text}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-3 flex items-center gap-2 text-xs text-ink-soft">
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#eee9f1]" role="progressbar" aria-label="Progress" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><div className="h-full rounded-full bg-emerald-500 transition-all duration-500" style={{ width: `${pct}%` }} /></div>
        <span className="tabular">{pct}%</span>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-faint">
        {p.due_date && <span className={cx('inline-flex items-center gap-1', late && 'font-medium text-red-600')}><CalendarDays className="h-3.5 w-3.5" />{fmtDate(p.due_date)}</span>}
        {p.owner && <span className="inline-flex items-center gap-1"><UserRound className="h-3.5 w-3.5" />{p.owner}</span>}
        <select aria-label={`Move ${p.title}`} value={p.status} onChange={(e) => onPatch({ status: e.target.value as Status })} className="ml-auto h-10 rounded-lg border border-[#e2dce7] bg-white px-2 text-xs text-ink-soft md:h-7 md:rounded md:px-1.5">
          {COLUMNS.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
      </div>
    </article>
  );
}

function PlanDialog({ value: v, onChange, onSaved }: { value: Partial<Plan> | null; onChange: Dispatch<SetStateAction<Partial<Plan> | null>>; onSaved: () => void }) {
  const { busy, run } = useAction();
  const drafting = useAction();
  const [step, setStep] = useState('');
  if (!v) return null;
  const set = (c: Partial<Plan>) => onChange({ ...v, ...c });
  const steps = v.steps ?? [];
  const withStep = () => (step.trim() ? [...steps, { id: rid(), text: step.trim(), done: false }] : steps);
  const add = () => { set({ steps: withStep() }); setStep(''); };
  const save = async () => {
    const ok = await run(async () => {
      if (!v.title?.trim()) throw new Error('Write a title');
      const body = { title: v.title.trim(), details: v.details || null, outcome: v.outcome || null, status: v.status, priority: v.priority, owner: v.owner || null, due_date: v.due_date || null, progress: v.progress ?? 0, steps: withStep().filter((s) => s.text.trim()) };
      return v.id ? db.update('plans', v.id, body) : db.create('plans', body);
    }, 'Plan saved');
    if (ok) { setStep(''); onSaved(); }
  };
  const draft = () =>
    drafting.run(async () => {
      const r = await api<{ details: string; outcome: string; steps: string[] }>('/ai/plan', { body: { title: v.title, details: v.details } });
      // From the latest value, so anything typed while waiting is kept
      onChange((now) => now && { ...now, details: r.details || now.details, outcome: now.outcome || r.outcome, steps: [...(now.steps ?? []), ...r.steps.map((text) => ({ id: rid(), text, done: false }))] });
    }, 'Draft ready. Check it, then save');
  return (
    <Modal
      open
      onClose={() => onChange(null)}
      size="lg"
      title={v.id ? 'Edit plan' : 'New plan'}
      footer={
        <>
          {v.id && <Button variant="danger" className="mr-auto" onClick={async () => { if ((await confirmDelete('this plan')) && (await run(() => db.remove('plans', v.id!), 'Plan deleted'))) onSaved(); }}>Delete</Button>}
          <Button variant="secondary" onClick={() => onChange(null)}>Cancel</Button>
          <Button loading={busy} onClick={save}>Save</Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field label="Plan *"><Input value={v.title ?? ''} onChange={(e) => set({ title: e.target.value })} autoFocus placeholder="e.g. Christmas offer ads" /></Field>
        <Field label="What we need to do"><Textarea rows={4} value={v.details ?? ''} onChange={(e) => set({ details: e.target.value })} /></Field>
        <Button size="sm" variant="secondary" loading={drafting.busy} disabled={!v.title?.trim()} icon={<Sparkles className="h-3.5 w-3.5" />} onClick={draft}>Fill in with AI</Button>
        <Field label="Expected outcome"><Textarea rows={2} value={v.outcome ?? ''} onChange={(e) => set({ outcome: e.target.value })} placeholder="What will be true when this is finished?" /></Field>
        <div>
          <span className="label">Steps</span>
          <ul className="space-y-1.5">
            {steps.map((s) => (
              <li key={s.id} className="flex items-center gap-2">
                <input type="checkbox" aria-label={`Done: ${s.text}`} checked={s.done} onChange={() => set({ steps: steps.map((x) => (x.id === s.id ? { ...x, done: !x.done } : x)) })} className="h-4 w-4 accent-emerald-600" />
                <Input aria-label="Step" value={s.text} onChange={(e) => set({ steps: steps.map((x) => (x.id === s.id ? { ...x, text: e.target.value } : x)) })} />
                <button onClick={() => set({ steps: steps.filter((x) => x.id !== s.id) })} aria-label="Remove step" className="hit rounded p-1.5 text-ink-faint hover:bg-red-50 hover:text-red-600"><X className="h-4 w-4" /></button>
              </li>
            ))}
          </ul>
          <div className="mt-1.5 flex gap-2">
            <Input value={step} aria-label="New step" placeholder="Add a step" onChange={(e) => setStep(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} />
            <Button variant="secondary" onClick={add} disabled={!step.trim()}>Add</Button>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Stage"><Select value={v.status} onChange={(e) => set({ status: e.target.value as Status })} options={COLUMNS.map((c) => ({ value: c.id, label: c.label }))} /></Field>
          <Field label="Priority"><Select value={v.priority} onChange={(e) => set({ priority: e.target.value as Plan['priority'] })} options={[{ value: 'high', label: 'High' }, { value: 'medium', label: 'Medium' }, { value: 'low', label: 'Low' }]} /></Field>
          <Field label="Who"><Input value={v.owner ?? ''} onChange={(e) => set({ owner: e.target.value })} /></Field>
          <Field label="Finish by"><Input type="date" value={v.due_date ?? ''} onChange={(e) => set({ due_date: e.target.value })} /></Field>
        </div>
        {steps.length === 0 ? (
          <Field label={`Progress: ${v.progress ?? 0}%`} hint="With steps, progress is counted from the ones you tick"><input type="range" min={0} max={100} step={5} value={v.progress ?? 0} onChange={(e) => set({ progress: Number(e.target.value) })} className="w-full accent-emerald-600" /></Field>
        ) : (
          <p className="text-xs text-ink-faint">Progress: {progressOf({ status: v.status!, steps, progress: 0 })}%, from the steps ticked.</p>
        )}
      </div>
    </Modal>
  );
}
