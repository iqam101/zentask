import { useMemo, useState } from 'react';
import { Copy, ExternalLink, Eye, EyeOff, KeyRound, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import { api } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import { Badge, Button, Card, Empty, Field, Input, Modal, Select, Spinner, Textarea, Toggle, confirmDelete, useAction, useToast } from './ui';

type Kind = 'website' | 'system';
interface Login { id?: string; label: string; url: string; username: string; common: boolean; password: string; unreadable?: boolean }
interface Demo { id?: string; kind: Kind; name: string; niche: string | null; url: string | null; notes: string | null; logins: Login[] }

const newLogin = (): Login => ({ label: '', url: '', username: '', common: false, password: '' });

/** The text to paste to a client. Our own notes are never included. */
function shareText(d: Demo, common: string) {
  const parts = [[d.name + (d.niche ? ` (${d.niche})` : ''), d.url].filter(Boolean).join('\n')];
  for (const l of d.logins) {
    const password = l.common ? common : l.password;
    parts.push([l.label, l.url && l.url !== d.url && `Link: ${l.url}`, l.username && `Username: ${l.username}`, password && `Password: ${password}`].filter(Boolean).join('\n'));
  }
  return parts.filter(Boolean).join('\n\n');
}
/** A first name from a pasted link: https://sky-travels.lk/login → Sky Travels */
function nameFrom(link: string) {
  try {
    const host = new URL(/^https?:\/\//i.test(link) ? link : `https://${link}`).hostname.replace(/^www\./, '');
    return host.includes('.') ? host.split('.')[0].split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ') : '';
  } catch {
    return '';
  }
}

export function DemoSites({ kind }: { kind: Kind }) {
  const { data, error, reload } = useApi<{ items: (Demo & { id: string })[]; common_password: string }>('/demos');
  const [q, setQ] = useState('');
  const [niche, setNiche] = useState('');
  const [editing, setEditing] = useState<Demo | null>(null);
  const [settingCommon, setSettingCommon] = useState(false);
  const { run } = useAction();
  const toast = useToast();

  const mine = useMemo(() => (data?.items ?? []).filter((d) => d.kind === kind), [data, kind]);
  const niches = useMemo(() => [...new Set((data?.items ?? []).map((d) => d.niche).filter(Boolean) as string[])].sort(), [data]);
  const mineNiches = niches.filter((n) => mine.some((d) => d.niche === n));
  if (error && !data) return <Card><Empty title="Could not load this list">{error}</Empty></Card>;
  if (!data) return <Spinner />;

  const common = data.common_password;
  const find = q.trim().toLowerCase();
  const chosen = mineNiches.includes(niche) ? niche : '';
  const shown = mine.filter((d) => (!chosen || d.niche === chosen)
    && (!find || [d.name, d.niche, d.url, d.notes, ...d.logins.flatMap((l) => [l.label, l.url])].some((v) => v?.toLowerCase().includes(find))));
  const copy = (value: string, what: string) => navigator.clipboard.writeText(value).then(() => toast(`${what} copied`), () => toast('Could not copy. Select the text instead.', 'err'));

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[180px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" />
          <Input className="pl-9" placeholder="Search name, niche or link…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {mineNiches.length > 1 && <div className="w-40"><Select aria-label="Niche" value={chosen} onChange={(e) => setNiche(e.target.value)} placeholder="All niches" options={mineNiches.map((n) => ({ value: n, label: n }))} /></div>}
        <Button variant="secondary" icon={<KeyRound className="h-4 w-4" />} onClick={() => setSettingCommon(true)}>Common password</Button>
        <Button icon={<Plus className="h-4 w-4" />} onClick={() => setEditing({ kind, name: '', niche: chosen, url: '', notes: '', logins: [] })}>Add {kind}</Button>
      </div>

      {shown.length === 0 ? (
        <Card><Empty title={mine.length ? 'Nothing matches your search' : `No ${kind}s yet`}>{!mine.length && `Add the ${kind}s you built, so you can share them with clients.`}</Empty></Card>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {shown.map((d) => (
            <Card key={d.id} className="flex flex-col p-4">
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2"><h3 className="font-semibold text-ink">{d.name}</h3>{d.niche && <Badge tone="brand">{d.niche}</Badge>}</div>
                  {d.url && <SiteLink url={d.url} />}
                </div>
                <Button size="icon" variant="ghost" aria-label={`Edit ${d.name}`} onClick={() => setEditing(d)}><Pencil className="h-4 w-4" /></Button>
                <Button size="icon" variant="ghost" aria-label={`Delete ${d.name}`} onClick={async () => { if (await confirmDelete(`"${d.name}" and its logins`)) { await run(() => api(`/demos/${d.id}`, { method: 'DELETE' }), 'Deleted'); reload(); } }}><Trash2 className="h-4 w-4" /></Button>
              </div>
              {d.logins.map((l) => <LoginRow key={l.id} login={l} siteUrl={d.url} common={common} copy={copy} />)}
              {d.notes && <p className="mt-3 whitespace-pre-wrap text-sm text-ink-soft">{d.notes}</p>}
              <div className="mt-auto pt-3">
                <Button size="sm" variant="secondary" icon={<Copy className="h-3.5 w-3.5" />} onClick={() => copy(shareText(d, common), d.logins.length ? 'Link and login' : 'Details')}>Copy for client</Button>
              </div>
            </Card>
          ))}
        </div>
      )}
      {editing && <DemoForm start={editing} niches={niches} common={common} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
      {settingCommon && <CommonPassword value={common} onClose={() => setSettingCommon(false)} onSaved={() => { setSettingCommon(false); reload(); }} />}
    </div>
  );
}

const SiteLink = ({ url }: { url: string }) => (
  <a href={url} target="_blank" rel="noreferrer" className="flex min-w-0 items-center gap-1 text-sm text-brand-700 hover:underline">
    <span className="truncate">{url.replace(/^https?:\/\//, '').replace(/\/$/, '')}</span><ExternalLink className="h-3 w-3 shrink-0" />
  </a>
);

function LoginRow({ login: l, siteUrl, common, copy }: { login: Login; siteUrl: string | null; common: string; copy: (v: string, what: string) => void }) {
  const [show, setShow] = useState(false);
  const password = l.common ? common : l.password;
  const small = 'hit rounded p-1.5 text-ink-faint hover:bg-brand-100 hover:text-ink';
  return (
    <div className="mt-3 rounded-lg bg-[#f8f6f9] px-3 py-2 text-sm">
      {l.label && <div className="font-medium">{l.label}</div>}
      {l.url && l.url !== siteUrl && <SiteLink url={l.url} />}
      {l.username && (
        <div className="flex items-center gap-2">
          <span className="w-20 shrink-0 text-ink-faint">Username</span><span className="min-w-0 flex-1 break-all">{l.username}</span>
          <button className={small} aria-label="Copy username" onClick={() => copy(l.username, 'Username')}><Copy className="h-3.5 w-3.5" /></button>
        </div>
      )}
      {(password || l.common || l.unreadable) && (
        <div className="flex items-center gap-2">
          <span className="w-20 shrink-0 text-ink-faint">Password</span>
          {password ? (
            <>
              <span className="min-w-0 flex-1 break-all">{show ? <span className="font-mono">{password}</span> : '••••••••'}{l.common && <span className="ml-2 text-xs text-ink-faint">common</span>}</span>
              <button className={small} aria-label={show ? 'Hide password' : 'Show password'} onClick={() => setShow(!show)}>{show ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}</button>
              <button className={small} aria-label="Copy password" onClick={() => copy(password, 'Password')}><Copy className="h-3.5 w-3.5" /></button>
            </>
          ) : <span className="text-amber-700">{l.common ? 'Common password not set yet' : "Can't be read any more. Edit and enter it again."}</span>}
        </div>
      )}
    </div>
  );
}

function DemoForm({ start, niches, common, onClose, onSaved }: { start: Demo; niches: string[]; common: string; onClose: () => void; onSaved: () => void }) {
  const [d, setD] = useState<Demo>(start);
  const { busy, run } = useAction();
  const setLogin = (i: number, patch: Partial<Login>) => setD({ ...d, logins: d.logins.map((l, n) => (n === i ? { ...l, ...patch } : l)) });
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const { id, ...body } = d;
    if (await run(() => api(id ? `/demos/${id}` : '/demos', { method: id ? 'PUT' : 'POST', body }), 'Saved')) onSaved();
  };
  return (
    <Modal open onClose={onClose} size="lg" title={`${d.id ? 'Edit' : 'Add'} ${start.kind}`}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="demo-form" loading={busy} disabled={!d.name.trim()}>Save</Button></>}>
      <form id="demo-form" onSubmit={save} autoComplete="off" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Link" className="sm:col-span-2"><Input autoFocus inputMode="url" placeholder="Paste the link" value={d.url ?? ''} onChange={(e) => setD({ ...d, url: e.target.value })} onBlur={() => !d.name.trim() && d.url && setD({ ...d, name: nameFrom(d.url.trim()) })} /></Field>
        <Field label="Name *"><Input value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} /></Field>
        <Field label="Niche"><Input list="demo-niches" placeholder="e.g. Travel, Restaurant" value={d.niche ?? ''} onChange={(e) => setD({ ...d, niche: e.target.value })} /><datalist id="demo-niches">{niches.map((n) => <option key={n} value={n} />)}</datalist></Field>
        <div className="space-y-3 sm:col-span-2">
          {d.logins.map((l, i) => (
            <div key={l.id ?? `new${i}`} className="rounded-lg border border-[#e2dce7] p-3">
              <div className="mb-2 flex items-center justify-between"><span className="text-sm font-medium">Login {i + 1}</span><button type="button" aria-label={`Remove login ${i + 1}`} className="hit rounded p-1 text-ink-faint hover:text-red-600" onClick={() => setD({ ...d, logins: d.logins.filter((_, n) => n !== i) })}><X className="h-4 w-4" /></button></div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="Portal"><Input placeholder="e.g. Admin, Staff, Customer" value={l.label} onChange={(e) => setLogin(i, { label: e.target.value })} /></Field>
                <Field label="Portal link (if different)"><Input inputMode="url" value={l.url} onChange={(e) => setLogin(i, { url: e.target.value })} /></Field>
                <Field label="Username (if there is one)"><Input autoComplete="off" value={l.username} onChange={(e) => setLogin(i, { username: e.target.value })} /></Field>
                <Field label="Password" hint={l.common && !common ? 'Set it with the "Common password" button.' : l.unreadable ? "The saved password can't be read any more. Enter it again." : undefined}><Input autoComplete="off" disabled={l.common} value={l.common ? 'Common password' : l.password} onChange={(e) => setLogin(i, { password: e.target.value })} /></Field>
              </div>
              <div className="mt-2"><Toggle checked={l.common} onChange={(v) => setLogin(i, { common: v })} label="Use our common password" /></div>
            </div>
          ))}
          <Button type="button" size="sm" variant="secondary" icon={<Plus className="h-3.5 w-3.5" />} disabled={d.logins.length >= 12} onClick={() => setD({ ...d, logins: [...d.logins, { ...newLogin(), common: !!common }] })}>Add login</Button>
        </div>
        <Field label="Notes (only for us)" className="sm:col-span-2"><Textarea value={d.notes ?? ''} onChange={(e) => setD({ ...d, notes: e.target.value })} /></Field>
      </form>
    </Modal>
  );
}

function CommonPassword({ value, onClose, onSaved }: { value: string; onClose: () => void; onSaved: () => void }) {
  const [password, setPassword] = useState(value);
  const { busy, run } = useAction();
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (await run(() => api('/demos/common-password', { method: 'PUT', body: { password } }), password ? 'Common password saved' : 'Common password removed')) onSaved();
  };
  return (
    <Modal open onClose={onClose} size="sm" title="Common password" footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" form="common-form" loading={busy} disabled={password === value}>Save</Button></>}>
      <form id="common-form" onSubmit={save} autoComplete="off">
        <Field label="Password you use for demo logins" hint="Every login set to use the common password shows this one. Changing it here does not change it on the websites themselves."><Input autoFocus autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
      </form>
    </Modal>
  );
}
