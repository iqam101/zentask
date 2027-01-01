import { useState, type ReactNode } from 'react';
import { ExternalLink, RefreshCw } from 'lucide-react';
import { api } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import { Badge, Button, Card, Empty, Modal, Spinner, useAction, type Tone } from './ui';

export type Row = Record<string, string>;
export const isLink = (v: string) => /^https:\/\/\S+$/.test(v);
const TONES: Record<string, Tone> = { high: 'red', medium: 'amber', low: 'gray', done: 'green', published: 'green', live: 'green', ready: 'blue', 'to do': 'amber', draft: 'gray', 'not started': 'gray' };

/** One list of the planner sheet, read live from Google. The first column is the heading of each card. */
export function SheetList({ tab, badges = [], empty, actions }: { tab: string; badges?: string[]; empty: string; actions?: (r: Row, title: string) => ReactNode }) {
  const { data, error, loading, setData } = useApi<Row[]>(`/marketing/sheet/${encodeURIComponent(tab)}`);
  const { busy, run } = useAction();
  const [open, setOpen] = useState<number | null>(null);
  const [viewing, setViewing] = useState<{ file: string; title: string; row: Row } | null>(null);
  const refresh = () => run(async () => setData(await api<Row[]>(`/marketing/sheet/${encodeURIComponent(tab)}?fresh=1`)));
  if (error) return <Card className="p-5 text-sm"><p role="alert" className="mb-3 text-red-600">{error}</p><Button variant="secondary" loading={busy} onClick={refresh}>Try again</Button></Card>;
  if (loading || !data) return <Spinner />;
  return (
    <div>
      <div className="mb-2 flex items-center justify-between text-sm text-ink-soft">
        <span>{data.length} {data.length === 1 ? 'item' : 'items'}</span>
        <Button variant="ghost" size="sm" loading={busy} onClick={refresh}><RefreshCw className="h-4 w-4" /> Refresh</Button>
      </div>
      {!data.length && <Card><Empty title={empty} /></Card>}
      <div className="space-y-2">
        {data.map((r, i) => {
          const [title, ...rest] = Object.entries(r).filter(([, v]) => v);
          const body = rest.filter(([k]) => !badges.includes(k));
          const long = body.some(([, v]) => v.length > 160) || body.length > 3;
          const shown = !long || open === i ? body : body.slice(0, 2);
          const file = /drive\.google\.com\/file\/d\/([\w-]+)/.exec(r['Media file'] ?? '')?.[1];
          return (
            <Card key={i} className="p-4">
              {file && <button type="button" aria-label={`View ${title?.[1] ?? 'picture'}`} onClick={() => setViewing({ file, title: title?.[1] ?? '', row: r })} className="mb-3 block w-fit"><img src={`/api/drive/files/${file}/view`} alt={title?.[1] ?? ''} loading="lazy" onError={(e) => { e.currentTarget.style.display = 'none'; }} className="h-80 max-w-full rounded-lg object-contain" /></button>}
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h3 className="min-w-0 flex-1 font-semibold">{title?.[1]}</h3>
                <div className="flex flex-wrap gap-1">{badges.filter((b) => r[b]).map((b) => <Badge key={b} tone={TONES[r[b].toLowerCase()] ?? 'brand'}>{r[b]}</Badge>)}</div>
              </div>
              <dl className="mt-2 space-y-2 text-sm">
                {shown.map(([k, v]) => (
                  <div key={k}>
                    <dt className="text-xs font-medium text-ink-faint">{k}</dt>
                    <dd className={long && open !== i ? 'line-clamp-2 whitespace-pre-line' : 'whitespace-pre-line break-words'}>
                      {isLink(v) ? <a href={v} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-brand-700 underline">Open <ExternalLink className="h-3.5 w-3.5" /></a> : v}
                    </dd>
                  </div>
                ))}
              </dl>
              {long && <button className="hit mt-2 text-sm font-medium text-brand-700" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)}>{open === i ? 'Show less' : 'Show all'}</button>}
              {actions?.(r, title?.[1] ?? '')}
            </Card>
          );
        })}
      </div>
      <Modal open={!!viewing} onClose={() => setViewing(null)} size="xl" title={viewing?.title ?? ''} footer={viewing && actions?.(viewing.row, viewing.title)}>
        {viewing && <img src={`/api/drive/files/${viewing.file}/view`} alt={viewing.title} className="mx-auto h-[70dvh] w-full rounded-lg object-contain" />}
      </Modal>
    </div>
  );
}
