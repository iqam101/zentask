import { useEffect, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button, Modal } from './ui';

interface Viewable { id: string; kind: string; title: string; caption: string; media: string }

/** One post at full size with its whole caption, so it can be judged before approving. */
export function PostViewer({ posts, id, onMove, onClose, info, actions }: { posts: Viewable[]; id: string | null; onMove: (id: string) => void; onClose: () => void; info: (id: string) => ReactNode; actions: (id: string) => ReactNode }) {
  const i = posts.findIndex((p) => p.id === id);
  const p = posts[i];
  return (
    <Modal open={!!p} onClose={onClose} size="xl" title={p?.title ?? ''} footer={p && (
      <>
        <div className="mr-auto flex items-center gap-2">
          <Button variant="secondary" aria-label="Previous post" disabled={i === 0} onClick={() => onMove(posts[i - 1].id)}><ChevronLeft className="h-4 w-4" /></Button>
          <span className="text-sm tabular-nums text-ink-soft">{i + 1} of {posts.length}</span>
          <Button variant="secondary" aria-label="Next post" disabled={i === posts.length - 1} onClick={() => onMove(posts[i + 1].id)}><ChevronRight className="h-4 w-4" /></Button>
        </div>
        {actions(p.id)}
      </>
    )}>
      {p && (
        <div key={p.id} className="grid gap-4 md:grid-cols-[minmax(0,1fr)_320px]">
          <Media p={p} />
          <div className="min-w-0 space-y-3">
            {info(p.id)}
            <p className="whitespace-pre-line break-words text-sm">{p.caption}</p>
          </div>
        </div>
      )}
    </Modal>
  );
}

function Media({ p }: { p: Viewable }) {
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => setState('loading'), [attempt]);
  const src = `/api/drive/files/${p.media}`;
  const size = 'h-full w-full object-contain';
  return (
    <div className="relative h-[62dvh] overflow-hidden rounded-xl bg-[#17112b] md:h-[70dvh]">
      {state === 'failed' ? (
        <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center text-sm text-white">
          <p role="alert">This file didn't load. Check your connection and try again.</p>
          <Button variant="secondary" onClick={() => setAttempt(attempt + 1)}>Try again</Button>
        </div>
      ) : p.kind === 'image'
        ? <img key={attempt} src={`${src}/view`} alt={p.title} className={size} onLoad={() => setState('ready')} onError={() => setState('failed')} />
        : <video key={attempt} src={`${src}/view`} controls autoPlay playsInline preload="auto" className={size} onLoadedData={() => setState('ready')} onError={() => setState('failed')} />}
      {state === 'loading' && <p role="status" className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-white">Loading…</p>}
    </div>
  );
}
