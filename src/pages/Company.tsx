import { useEffect, useState } from 'react';
import { Check, ExternalLink, Plus, Star, Trash2, X } from 'lucide-react';
import { db } from '@/lib/api';
import { fmtDate, money } from '@/lib/format';
import { DemoSites } from '@/components/DemoSites';
import { CrudList } from '@/components/CrudList';
import { Badge, Button, Card, Empty, Input, PageHeader, Spinner, Tabs, confirmDelete, cx, useAction } from '@/components/ui';

type Tab = 'notes' | 'links' | 'packages' | 'websites' | 'systems' | 'reviews' | 'goals' | 'documents';

export default function Company() {
  const [tab, setTab] = useState<Tab>('notes');
  return (
    <div>
      <PageHeader title="Zenthoz" subtitle="Company notes, links, service packages, websites, systems, reviews, goals and documents" />
      <Tabs<Tab> full
        className="mb-4"
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'notes', label: 'Quick notes' },
          { value: 'links', label: 'Links' },
          { value: 'packages', label: 'Packages' },
          { value: 'websites', label: 'Websites' },
          { value: 'systems', label: 'Systems' },
          { value: 'reviews', label: 'Reviews' },
          { value: 'goals', label: 'Goals' },
          { value: 'documents', label: 'Documents' },
        ]}
      />
      {tab === 'notes' && <Notepads />}
      {tab === 'links' && (
        <CrudList
          table="important_links"
          addLabel="Add link"
          searchKeys={['title', 'url', 'category', 'description']}
          fields={[{ key: 'title', label: 'Title', required: true }, { key: 'category', label: 'Category' }, { key: 'url', label: 'URL', type: 'url', required: true, full: true }, { key: 'description', label: 'Description', type: 'textarea' }]}
          columns={[
            { label: 'Link', render: (r: any) => <a href={r.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-brand-700 hover:underline">{r.title}<ExternalLink className="h-3 w-3" /></a> },
            { label: 'Category', render: (r: any) => r.category },
            { label: 'Notes', render: (r: any) => <span className="text-ink-soft">{r.description}</span> },
          ]}
          mobile={(r: any) => ({ title: r.title, subtitle: r.category, right: <a href={r.url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}><ExternalLink className="h-4 w-4 text-brand-700" /></a> })}
        />
      )}
      {tab === 'packages' && (
        <CrudList
          table="quotation_packages"
          addLabel="Add package"
          defaults={{ is_active: 1, unit: 'package' }}
          searchKeys={['name', 'category', 'description']}
          fields={[{ key: 'name', label: 'Package', required: true }, { key: 'category', label: 'Category' }, { key: 'price', label: 'Price (LKR)', type: 'number', required: true }, { key: 'unit', label: 'Unit' }, { key: 'is_active', label: 'Active', type: 'toggle' }, { key: 'description', label: 'Description (shown on quotations)', type: 'textarea' }]}
          columns={[
            { label: 'Package', render: (r: any) => <div><div className="font-medium">{r.name}</div><div className="line-clamp-1 text-xs text-ink-faint">{r.description}</div></div> },
            { label: 'Category', render: (r: any) => r.category },
            { label: 'Price', align: 'right', render: (r: any) => money(r.price) },
          ]}
          mobile={(r: any) => ({ title: r.name, subtitle: r.category, right: money(r.price) })}
        />
      )}
      {tab === 'websites' && <DemoSites key="website" kind="website" />}
      {tab === 'systems' && <DemoSites key="system" kind="system" />}
      {tab === 'reviews' && (
        <CrudList
          table="platform_reviews"
          addLabel="Add review"
          defaults={{ platform: 'google', rating: 5 }}
          searchKeys={['reviewer_name', 'review_text', 'platform']}
          fields={[
            { key: 'reviewer_name', label: 'Reviewer', required: true },
            { key: 'platform', label: 'Platform', options: ['google', 'facebook', 'linkedin', 'fiverr', 'upwork', 'other'].map((v) => ({ value: v, label: v })) },
            { key: 'rating', label: 'Rating (1–5)', type: 'number' },
            { key: 'review_date', label: 'Date', type: 'date' },
            { key: 'review_url', label: 'Link', type: 'url', full: true },
            { key: 'is_client', label: 'Is a client', type: 'toggle' },
            { key: 'responded', label: 'We replied', type: 'toggle' },
            { key: 'review_text', label: 'Review', type: 'textarea' },
          ]}
          columns={[
            { label: 'Reviewer', render: (r: any) => <div><div className="font-medium">{r.reviewer_name}</div><div className="line-clamp-2 text-xs text-ink-soft">{r.review_text}</div></div> },
            { label: 'Platform', render: (r: any) => <span className="capitalize">{r.platform}</span> },
            { label: 'Rating', render: (r: any) => <Stars n={r.rating} /> },
            { label: 'Date', render: (r: any) => fmtDate(r.review_date) },
            { label: 'Replied', render: (r: any) => (r.responded ? <Badge tone="green">Yes</Badge> : <Badge tone="amber">No</Badge>) },
          ]}
          mobile={(r: any) => ({ title: r.reviewer_name, subtitle: <span className="capitalize">{r.platform} · {fmtDate(r.review_date)}</span>, right: <Stars n={r.rating} /> })}
        />
      )}
      {tab === 'goals' && (
        <CrudList
          table="company_goals"
          addLabel="Add goal"
          defaults={{ currency: 'LKR' }}
          fields={[{ key: 'title', label: 'Goal', required: true, full: true }, { key: 'target_amount', label: 'Target amount', type: 'number' }, { key: 'currency', label: 'Currency' }, { key: 'period_start', label: 'From', type: 'date' }, { key: 'period_end', label: 'To', type: 'date' }, { key: 'notes', label: 'Notes', type: 'textarea' }]}
          columns={[
            { label: 'Goal', render: (r: any) => <span className="font-medium">{r.title}</span> },
            { label: 'Period', render: (r: any) => `${fmtDate(r.period_start)} – ${fmtDate(r.period_end)}` },
            { label: 'Target', align: 'right', render: (r: any) => money(r.target_amount, r.currency) },
          ]}
          mobile={(r: any) => ({ title: r.title, subtitle: `${fmtDate(r.period_start)} – ${fmtDate(r.period_end)}`, right: money(r.target_amount, r.currency) })}
        />
      )}
      {tab === 'documents' && (
        <CrudList
          table="company_documents"
          addLabel="Add document"
          defaults={{ doc_type: 'other' }}
          searchKeys={['name', 'doc_type', 'notes']}
          fields={[{ key: 'name', label: 'Name', required: true }, { key: 'doc_type', label: 'Type', options: ['registration', 'tax', 'contract', 'policy', 'template', 'other'].map((v) => ({ value: v, label: v })) }, { key: 'file_url', label: 'File link (Drive etc.)', type: 'url', full: true }, { key: 'notes', label: 'Notes', type: 'textarea' }]}
          columns={[
            { label: 'Document', render: (r: any) => r.file_url ? <a href={r.file_url} target="_blank" rel="noreferrer" className="font-medium text-brand-700 hover:underline">{r.name}</a> : <span className="font-medium">{r.name}</span> },
            { label: 'Type', render: (r: any) => <span className="capitalize">{r.doc_type}</span> },
            { label: 'Notes', render: (r: any) => <span className="text-ink-soft">{r.notes}</span> },
          ]}
          mobile={(r: any) => ({ title: r.name, subtitle: r.doc_type })}
        />
      )}
    </div>
  );
}

const Stars = ({ n }: { n: number }) => (
  <span className="inline-flex">{Array.from({ length: 5 }, (_, i) => <Star key={i} className={cx('h-3.5 w-3.5', i < n ? 'fill-amber-400 text-amber-400' : 'text-gray-300')} />)}</span>
);

interface Pad { id: string; title: string; color: string; position: number }
interface Note { id: string; notepad_id: string; content: string; completed: number; deadline: string | null }

const COLORS: Record<string, string> = {
  yellow: 'bg-amber-50 border-amber-200',
  pink: 'bg-pink-50 border-pink-200',
  blue: 'bg-sky-50 border-sky-200',
  green: 'bg-emerald-50 border-emerald-200',
  purple: 'bg-brand-50 border-brand-200',
};

function Notepads() {
  const [pads, setPads] = useState<Pad[] | null>(null);
  const [notes, setNotes] = useState<Note[]>([]);
  const [newPad, setNewPad] = useState('');
  const { run } = useAction();

  const load = async () => {
    const [p, n] = await Promise.all([db.list<Pad>('sticky_notepads'), db.list<Note>('sticky_notes')]);
    setPads(p);
    setNotes(n);
  };
  useEffect(() => {
    load();
  }, []);

  const addPad = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPad.trim()) return;
    const colors = Object.keys(COLORS);
    await run(() => db.create('sticky_notepads', { title: newPad.trim(), color: colors[(pads?.length ?? 0) % colors.length], position: pads?.length ?? 0 }));
    setNewPad('');
    load();
  };

  if (!pads) return <Spinner />;
  return (
    <div>
      <form onSubmit={addPad} className="mb-4 flex gap-2">
        <Input placeholder="New notepad name (e.g. This week)…" value={newPad} onChange={(e) => setNewPad(e.target.value)} />
        <Button type="submit" icon={<Plus className="h-4 w-4" />} disabled={!newPad.trim()}>Notepad</Button>
      </form>
      {pads.length === 0 ? <Card><Empty title="No notepads yet" /></Card> : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {pads.map((p) => <PadCard key={p.id} pad={p} notes={notes.filter((n) => n.notepad_id === p.id)} reload={load} />)}
        </div>
      )}
    </div>
  );
}

function PadCard({ pad, notes, reload }: { pad: Pad; notes: Note[]; reload: () => void }) {
  const [text, setText] = useState('');
  const { run } = useAction();
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    await run(() => db.create('sticky_notes', { notepad_id: pad.id, content: text.trim(), position: notes.length }));
    setText('');
    reload();
  };
  return (
    <div className={cx('rounded-xl border p-3', COLORS[pad.color] ?? COLORS.yellow)}>
      <div className="mb-2 flex items-center gap-2">
        <h3 className="flex-1 font-semibold">{pad.title}</h3>
        <button className="rounded p-1 text-ink-faint hover:text-red-600" onClick={async () => { if (confirmDelete(`notepad "${pad.title}"`)) { await run(() => db.remove('sticky_notepads', pad.id)); reload(); } }} aria-label="Delete notepad"><Trash2 className="h-4 w-4" /></button>
      </div>
      <ul className="space-y-1">
        {notes.map((n) => (
          <li key={n.id} className="group flex items-start gap-2 text-sm">
            <button onClick={async () => { await run(() => db.update('sticky_notes', n.id, { completed: n.completed ? 0 : 1 })); reload(); }} className={cx('mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border', n.completed ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-ink-faint bg-white')} aria-label="Toggle">
              {!!n.completed && <Check className="h-3 w-3" />}
            </button>
            <span className={cx('flex-1 whitespace-pre-wrap', n.completed && 'text-ink-faint line-through')}>{n.content}</span>
            <button className="opacity-60 hover:opacity-100 md:opacity-0 md:group-hover:opacity-100" onClick={async () => { await run(() => db.remove('sticky_notes', n.id)); reload(); }} aria-label="Delete note"><X className="h-3.5 w-3.5" /></button>
          </li>
        ))}
      </ul>
      <form onSubmit={add} className="mt-2">
        <input className="w-full rounded-lg border border-black/10 bg-white/70 px-2.5 py-1.5 text-sm focus:bg-white focus:outline-none" placeholder="Add a note…" value={text} onChange={(e) => setText(e.target.value)} />
      </form>
    </div>
  );
}
