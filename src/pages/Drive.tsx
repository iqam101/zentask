import { native } from '@/lib/native';
import { useCallback, useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ChevronLeft, ChevronRight, Copy, Download, ExternalLink, File as FileIcon, FileImage, FileSpreadsheet, FileText, Folder, FolderInput, FolderPlus, MoreVertical, Pencil, RotateCcw, Search, Trash2, Upload, X,
} from 'lucide-react';
import { useApi } from '@/lib/hooks';
import { fmtDate } from '@/lib/format';
import { FOLDER, canDownload, driveApi, driveLink, fileSize, previewKind, target, type DriveFile, type DriveStatus } from '@/lib/drive';
import { ask, Button, Card, Empty, Field, Input, Modal, PageHeader, Select, Spinner, Tabs, cx, useAction, useToast } from '@/components/ui';

type View = 'files' | 'all' | 'shared' | 'trash';
type Crumb = { id: string; name: string };

const isFolder = (f: DriveFile) => target(f).mimeType === FOLDER;
const downloadUrl = (f: DriveFile) => `/api/drive/files/${target(f).id}/download`;

function Icon({ file }: { file: DriveFile }) {
  const m = target(file).mimeType;
  if (isFolder(file)) return <Folder className="h-5 w-5 shrink-0 fill-brand-100 text-brand-500" />;
  if (m.startsWith('image/')) return <FileImage className="h-5 w-5 shrink-0 text-blue-500" />;
  if (/sheet|excel|csv/.test(m)) return <FileSpreadsheet className="h-5 w-5 shrink-0 text-green-600" />;
  if (/pdf|document|word|text/.test(m)) return <FileText className="h-5 w-5 shrink-0 text-red-500" />;
  return <FileIcon className="h-5 w-5 shrink-0 text-ink-faint" />;
}

export default function DrivePage() {
  const { data: status, error } = useApi<DriveStatus>('/drive/status');
  return (
    <div>
      <PageHeader title="Google Drive" subtitle={status?.connected ? status.email : undefined} />
      {error ? (
        <Card><Empty title={error} /></Card>
      ) : !status ? (
        <Spinner />
      ) : !status.connected ? (
        <Card>
          <Empty title="Google Drive isn't connected yet">
            <Link to="/settings?tab=drive" className="font-medium text-brand-600 underline">Connect it in Settings</Link>
          </Empty>
        </Card>
      ) : (
        <Browser email={status.email} />
      )}
    </div>
  );
}

function Browser({ email }: { email: string | null }) {
  const [params, setParams] = useSearchParams();
  const folder = params.get('folder') || 'root';
  const view = (params.get('view') as View) || 'files';
  const query = params.get('q') || '';
  const type = params.get('type') || '';
  const sort = params.get('sort') || '';
  const [text, setText] = useState(query);
  const [files, setFiles] = useState<DriveFile[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const [crumbs, setCrumbs] = useState<Crumb[]>([]);
  const [naming, setNaming] = useState<{ file?: DriveFile; name: string } | null>(null);
  const [moving, setMoving] = useState<DriveFile[] | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [menu, setMenu] = useState<DriveFile | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [uploading, setUploading] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const seq = useRef(0);
  const toast = useToast();
  const { busy, run } = useAction();

  const inFolder = view === 'files' && !query;

  const load = useCallback(
    async (page?: string) => {
      const n = page ? seq.current : ++seq.current;
      if (page) setMore(true);
      try {
        const r = await driveApi.list({ ...(query ? { q: query } : view === 'files' ? { folder } : { view }), ...(type ? { type } : {}), ...(sort ? { sort } : {}), ...(page ? { page } : {}) });
        if (n !== seq.current) return;
        setFiles((x) => (page && x ? [...x, ...r.files] : r.files));
        setNext(r.next);
        setError(null);
      } catch (e) {
        if (n !== seq.current) return;
        if (page) toast((e as Error).message, 'err');
        else setError((e as Error).message);
      } finally {
        if (page) setMore(false);
      }
    },
    [folder, view, query, type, sort, toast],
  );

  useEffect(() => {
    setFiles(null);
    setNext(null);
    setError(null);
    setSelected(new Set());
    setPreview(null);
    load();
  }, [load]);

  useEffect(() => setText(query), [query]);

  useEffect(() => {
    if (!inFolder || folder === 'root') return setCrumbs([]);
    let live = true;
    driveApi.path(folder).then((p) => live && setCrumbs(p)).catch(() => live && setCrumbs([]));
    return () => {
      live = false;
    };
  }, [folder, inFolder]);

  // Load the next page when the end of the list scrolls into view, so every file is reachable by scrolling.
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!next || more || !end.current) return;
    const o = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && load(next), { rootMargin: '600px' });
    o.observe(end.current);
    return () => o.disconnect();
  }, [next, more, load]);

  /** Go somewhere in Drive, keeping the chosen sort order. */
  const go = (p: Record<string, string>) => setParams({ ...p, ...(sort ? { sort } : {}) });
  const filter = (key: 'type' | 'sort', value: string) =>
    setParams((p) => {
      if (value) p.set(key, value);
      else p.delete(key);
      return p;
    }, { replace: true });
  const open = (id: string) => go(id === 'root' ? {} : { folder: id });
  const openItem = (f: DriveFile) => (isFolder(f) ? open(target(f).id) : setPreview(f.id));

  const upload = async (list: File[]) => {
    if (!list.length || uploading) return;
    let done = 0;
    for (const [i, f] of list.entries()) {
      setUploading(`Uploading ${i + 1} of ${list.length}: ${f.name}`);
      try {
        await driveApi.upload(f, folder);
        done++;
      } catch (e) {
        toast(`${f.name}: ${(e as Error).message}`, 'err');
      }
    }
    setUploading(null);
    if (done) toast(done === 1 ? 'File uploaded' : `${done} files uploaded`);
    load();
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    // A dropped folder arrives as an entry that can't be read as a file.
    const items = [...e.dataTransfer.items].filter((i) => i.kind === 'file');
    if (items.some((i) => i.webkitGetAsEntry()?.isDirectory)) return toast('Drop files, not folders. Create the folder here first.', 'err');
    upload([...e.dataTransfer.files]);
  };

  const saveName = () =>
    run(async () => {
      const n = naming!;
      if (!n.name.trim()) throw new Error('Enter a name');
      if (n.file) await driveApi.rename(n.file.id, n.name);
      else await driveApi.createFolder(n.name, folder);
      setNaming(null);
      load();
    }, naming?.file ? 'Renamed' : 'Folder created');

  /** Run something on several files; one failure doesn't stop the rest. */
  const each = async (list: DriveFile[], fn: (f: DriveFile) => Promise<unknown>, did: string) => {
    const failed: string[] = [];
    await run(async () => {
      for (const f of list) {
        try {
          await fn(f);
        } catch (e) {
          failed.push(`${f.name}: ${(e as Error).message}`);
        }
      }
      if (failed.length) toast(failed.length === 1 ? failed[0] : `${failed.length} items failed. ${failed[0]}`, 'err');
      if (failed.length < list.length) toast(list.length === 1 ? did : `${did}: ${list.length - failed.length} items`);
    });
    setSelected(new Set());
    load();
  };

  const trash = async (list: DriveFile[]) => {
    const what = list.length === 1 ? `"${list[0].name}"` : `${list.length} items`;
    if (!(await ask(`Move ${what} to Google's trash?${list.some((f) => f.mimeType === FOLDER) ? ' Everything inside a folder goes too.' : ''} You can restore from the Trash tab for 30 days.`))) return;
    setPreview(null);
    each(list, (f) => driveApi.trash(f.id), 'Moved to trash');
  };

  type Action = { label: string; icon: ReactNode; href?: string; external?: boolean; run?: () => void };
  const actions = (f: DriveFile): Action[] => {
    const c = f.capabilities ?? {};
    const then = (fn: () => void) => () => {
      setPreview(null);
      setMenu(null);
      fn();
    };
    return [
      canDownload(f) && !isFolder(f) && { label: 'Download', icon: <Download className="h-4 w-4" />, href: downloadUrl(f) },
      c.canRename !== false && { label: 'Rename', icon: <Pencil className="h-4 w-4" />, run: then(() => setNaming({ file: f, name: f.name })) },
      c.canMoveItemWithinDrive !== false && { label: 'Move', icon: <FolderInput className="h-4 w-4" />, run: then(() => setMoving([f])) },
      c.canCopy !== false && f.mimeType !== FOLDER && { label: 'Make a copy', icon: <Copy className="h-4 w-4" />, run: then(() => each([f], () => driveApi.copy(f.id), 'Copy made')) },
      f.webViewLink && { label: 'Open in Google Drive', icon: <ExternalLink className="h-4 w-4" />, href: driveLink(f.webViewLink, email), external: true },
      c.canTrash !== false && { label: 'Move to trash', icon: <Trash2 className="h-4 w-4 text-red-500" />, run: then(() => trash([f])) },
    ].filter((x) => !!x) as Action[];
  };
  const linkProps = (a: Action) => (a.external ? { target: '_blank', rel: 'noopener noreferrer' } : {});

  const picked = (files ?? []).filter((f) => selected.has(f.id));
  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (!n.delete(id)) n.add(id);
      return n;
    });
  const viewable = (files ?? []).filter((f) => !isFolder(f));
  const at = viewable.findIndex((f) => f.id === preview);

  return (
    <div
      onDragOver={(e) => {
        if (!inFolder) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setDragging(false)}
      onDrop={inFolder ? onDrop : undefined}
    >
      <Tabs<View>
        full
        className="mb-4"
        value={view}
        onChange={(v) => go(v === 'files' ? {} : { view: v })}
        tabs={[
          { value: 'files', label: 'My Drive' },
          { value: 'all', label: 'All files' },
          { value: 'shared', label: 'Shared with me' },
          { value: 'trash', label: 'Trash' },
        ]}
      />

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <form
          className="relative min-w-[200px] flex-1"
          onSubmit={(e) => {
            e.preventDefault();
            go(text.trim() ? { q: text.trim() } : {});
          }}
        >
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" />
          <Input className="pl-9 pr-9" placeholder="Search file names, then press Enter" aria-label="Search Google Drive" value={text} onChange={(e) => setText(e.target.value)} />
          {query && (
            <button type="button" onClick={() => go({})} aria-label="Clear search" className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-ink-faint hover:text-ink"><X className="h-4 w-4" /></button>
          )}
        </form>
        <Select
          className="!w-auto"
          aria-label="File type"
          value={type}
          onChange={(e) => filter('type', e.target.value)}
          options={[
            { value: '', label: 'All types' }, { value: 'folder', label: 'Folders' }, { value: 'pdf', label: 'PDFs' }, { value: 'image', label: 'Images' }, { value: 'video', label: 'Videos' },
            { value: 'document', label: 'Documents' }, { value: 'sheet', label: 'Spreadsheets' }, { value: 'slides', label: 'Presentations' },
          ].filter((o) => view !== 'all' || query || o.value !== 'folder')}
        />
        <Select
          className="!w-auto"
          aria-label="Sort by"
          value={sort || (!query && (view === 'all' || view === 'trash') ? 'newest' : 'name')}
          onChange={(e) => filter('sort', e.target.value)}
          options={[{ value: 'name', label: 'Name' }, { value: 'newest', label: 'Newest first' }, { value: 'oldest', label: 'Oldest first' }, { value: 'largest', label: 'Largest first' }]}
        />
        {inFolder && (
          <>
            <Button variant="secondary" icon={<FolderPlus className="h-4 w-4" />} onClick={() => setNaming({ name: '' })}>New folder</Button>
            <Button icon={<Upload className="h-4 w-4" />} loading={!!uploading} onClick={() => input.current?.click()}>Upload</Button>
            <input
              ref={input}
              type="file"
              multiple
              hidden
              onChange={(e) => {
                const list = [...(e.target.files ?? [])];
                e.target.value = '';
                upload(list);
              }}
            />
          </>
        )}
      </div>

      {uploading && <p className="mb-3 truncate text-sm text-ink-soft" role="status">{uploading}</p>}
      {query && <p className="mb-3 text-sm text-ink-soft">Results for "{query}"</p>}
      {inFolder && crumbs.length > 0 && <Crumbs crumbs={crumbs} onOpen={open} />}

      {picked.length > 0 && (
        <div className="sticky top-14 z-20 mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-brand-300 bg-brand-50 px-3 py-2 text-sm md:top-2">
          <span className="font-medium">{picked.length} selected</span>
          <div className="ml-auto flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={() => setSelected(new Set(files?.map((f) => f.id)))}>Select all shown</Button>
            <Button size="sm" variant="secondary" disabled={busy} icon={<FolderInput className="h-3.5 w-3.5" />} onClick={() => setMoving(picked)}>Move</Button>
            <Button size="sm" variant="danger" loading={busy} icon={<Trash2 className="h-3.5 w-3.5" />} onClick={() => trash(picked)}>Trash</Button>
            <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>Clear</Button>
          </div>
        </div>
      )}

      <Card className={cx('overflow-hidden', dragging && 'ring-2 ring-brand-500')}>
        {error ? (
          <Empty title={error}><button className="font-medium text-brand-600 underline" onClick={() => load()}>Try again</button></Empty>
        ) : !files ? (
          <Spinner />
        ) : !files.length ? (
          <Empty title={query || type ? 'No files match' : view === 'trash' ? 'Trash is empty' : 'Nothing here yet'}>{inFolder && 'Drop files here or use Upload.'}</Empty>
        ) : (
          <div className="divide-y divide-[#efecf1]">
            {files.map((f) => (
              <div key={f.id} className={cx('flex items-center gap-x-3 px-4 py-2.5', selected.has(f.id) ? 'bg-brand-50' : 'hover:bg-[#f5f3f6]/60')}>
                {view !== 'trash' && <input type="checkbox" className="h-4 w-4 shrink-0 accent-brand-500" aria-label={`Select ${f.name}`} checked={selected.has(f.id)} onChange={() => toggle(f.id)} />}
                <Icon file={f} />
                <div className="min-w-0 flex-1">
                  {view === 'trash' ? (
                    <span className="block truncate font-medium">{f.name}</span>
                  ) : (
                    <button onClick={() => openItem(f)} className="block w-full truncate text-left font-medium hover:text-brand-600">{f.name}</button>
                  )}
                  <div className="text-xs text-ink-faint">{[f.modifiedTime && fmtDate(f.modifiedTime), fileSize(f.size), f.shortcutDetails && 'Shortcut'].filter(Boolean).join(' · ')}</div>
                </div>
                {view === 'trash' ? (
                  f.capabilities?.canUntrash !== false && (
                    <Button size="sm" variant="secondary" disabled={busy} icon={<RotateCcw className="h-3.5 w-3.5" />} onClick={() => run(async () => { await driveApi.restore(f.id); load(); }, 'Restored')}>Restore</Button>
                  )
                ) : (
                  <>
                    <div className="hidden shrink-0 md:flex">
                      {actions(f).map((a) =>
                        a.href ? (
                          <a key={a.label} href={a.href} {...linkProps(a)} title={a.label} aria-label={`${a.label}: ${f.name}`} className="rounded-lg p-2 text-ink-soft hover:bg-brand-50">{a.icon}</a>
                        ) : (
                          <Button key={a.label} size="icon" variant="ghost" title={a.label} aria-label={`${a.label}: ${f.name}`} disabled={busy} onClick={a.run}>{a.icon}</Button>
                        ),
                      )}
                    </div>
                    <Button className="shrink-0 md:hidden" size="icon" variant="ghost" aria-label={`Actions for ${f.name}`} onClick={() => setMenu(f)}><MoreVertical className="h-4 w-4" /></Button>
                  </>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>
      {next && <div ref={end} className="mt-3 flex justify-center"><Button variant="secondary" loading={more} onClick={() => load(next)}>Show more</Button></div>}

      <Modal
        open={!!naming}
        onClose={() => setNaming(null)}
        size="sm"
        title={naming?.file ? 'Rename' : 'New folder'}
        footer={<><Button variant="secondary" onClick={() => setNaming(null)}>Cancel</Button><Button loading={busy} onClick={saveName}>{naming?.file ? 'Rename' : 'Create'}</Button></>}
      >
        {naming && (
          <form onSubmit={(e) => { e.preventDefault(); if (!busy) saveName(); }}>
            <Field label="Name"><Input autoFocus value={naming.name} onChange={(e) => setNaming({ ...naming, name: e.target.value })} /></Field>
          </form>
        )}
      </Modal>
      <Modal open={!!menu} onClose={() => setMenu(null)} size="sm" title={menu?.name}>
        {menu && actions(menu).map((a) => {
          const cls = 'flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-[15px] font-medium hover:bg-[#efecf1]';
          return a.href ? <a key={a.label} href={a.href} {...linkProps(a)} onClick={() => setMenu(null)} className={cls}>{a.icon}{a.label}</a> : <button key={a.label} onClick={a.run} className={cls}>{a.icon}{a.label}</button>;
        })}
      </Modal>

      <Modal
        open={at >= 0}
        onClose={() => setPreview(null)}
        size="xl"
        title={at >= 0 && <span className="block break-all">{viewable[at].name}</span>}
        footer={at >= 0 && (
          <>
            <div className="mr-auto flex gap-2">
              <Button size="sm" variant="secondary" aria-label="Previous file" disabled={at === 0} onClick={() => setPreview(viewable[at - 1].id)}><ChevronLeft className="h-4 w-4" /></Button>
              <Button size="sm" variant="secondary" aria-label="Next file" disabled={at === viewable.length - 1} onClick={() => setPreview(viewable[at + 1].id)}><ChevronRight className="h-4 w-4" /></Button>
            </div>
            {actions(viewable[at]).map((a) => {
              const cls = 'inline-flex items-center gap-1.5 rounded-lg border border-[#e2dce7] px-3 py-1.5 text-sm font-medium hover:bg-brand-50';
              const label = <span className="hidden sm:inline">{a.label}</span>;
              return a.href ? <a key={a.label} href={a.href} {...linkProps(a)} aria-label={a.label} className={cls}>{a.icon}{label}</a> : <button key={a.label} onClick={a.run} aria-label={a.label} disabled={busy} className={cls}>{a.icon}{label}</button>;
            })}
          </>
        )}
      >
        {at >= 0 && <Preview key={viewable[at].id} file={target(viewable[at])} />}
      </Modal>
      {moving && <MoveDialog files={moving} onClose={() => setMoving(null)} onMove={(to) => { const list = moving; setMoving(null); each(list, (f) => driveApi.move(f.id, to.id), `Moved to ${to.name}`); }} />}
    </div>
  );
}

function Crumbs({ crumbs, onOpen }: { crumbs: Crumb[]; onOpen: (id: string) => void }) {
  return (
    <nav aria-label="Folder path" className="mb-3 flex flex-wrap items-center gap-1 text-sm">
      {crumbs.map((c, i) => (
        <span key={c.id} className="flex items-center gap-1">
          {i > 0 && <ChevronRight className="h-3.5 w-3.5 text-ink-faint" />}
          {i === crumbs.length - 1 ? <span className="font-medium">{c.name}</span> : <button className="text-ink-soft hover:text-brand-600" onClick={() => onOpen(i === 0 && c.name === 'My Drive' ? 'root' : c.id)}>{c.name}</button>}
        </span>
      ))}
    </nav>
  );
}

const TEXT_LIMIT = 500_000;

function Preview({ file }: { file: DriveFile }) {
  const kind = previewKind(file.mimeType);
  const src = `/api/drive/files/${file.id}/view`;
  const [text, setText] = useState<string | null>(null);
  const [pdf, setPdf] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fallback, setFallback] = useState(kind === 'picture' || (!!native && kind === 'pdf')); // Android's web view can't show PDFs
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (kind !== 'pdf' && kind !== 'text') return;
    const stop = new AbortController();
    let url = '';
    (async () => {
      // An empty file has no range to ask for.
      const res = await fetch(src, { signal: stop.signal, headers: kind === 'text' && Number(file.size) > 0 ? { Range: `bytes=0-${TEXT_LIMIT - 1}` } : {} });
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error || 'The preview could not be loaded');
      if (kind === 'text') return setText(await res.text());
      const blob = await res.blob();
      if (stop.signal.aborted) return;
      url = URL.createObjectURL(new Blob([blob], { type: 'application/pdf' }));
      setPdf(url);
    })().catch((e) => !stop.signal.aborted && setError((e as Error).message));
    return () => {
      stop.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [kind, src, file.size]);

  const none = <Empty title="No preview for this file">Download it, or open it in Google Drive.</Empty>;
  if (error) return fallback ? none : <Empty title={error}>Download it, or open it in Google Drive.</Empty>;
  if (fallback)
    return (
      <div className="text-center">
        {!loaded && <Spinner label="Loading…" />}
        <img src={`/api/drive/files/${file.id}/thumb`} alt={`First page of ${file.name}`} className="mx-auto max-h-[66dvh] max-w-full" onLoad={() => setLoaded(true)} onError={() => setError('none')} />
        {loaded && <p className="mt-2 text-xs text-ink-faint">Only the first page is shown. Download the file or open it in Google Drive to see everything.</p>}
      </div>
    );
  if (kind === 'image')
    return (
      <>
        {!loaded && <Spinner label="Loading…" />}
        <img src={src} alt={file.name} className="mx-auto max-h-[70dvh] max-w-full" onLoad={() => setLoaded(true)} onError={() => { setLoaded(false); setFallback(true); }} />
      </>
    );
  if (kind === 'video') return <video src={src} controls className="mx-auto max-h-[70dvh] max-w-full" onError={() => setFallback(true)} />;
  if (kind === 'audio') return <audio src={src} controls className="w-full" onError={() => setError('This audio can\'t be played here')} />;
  if (kind === 'text')
    return text === null ? <Spinner label="Loading…" /> : (
      <>
        <pre className="whitespace-pre-wrap break-words text-xs">{text || 'This file is empty.'}</pre>
        {Number(file.size) > TEXT_LIMIT && <p className="mt-3 text-xs text-ink-faint">Only the beginning is shown. Download the file to see everything.</p>}
      </>
    );
  return !pdf ? <Spinner label="Loading…" /> : (
    <>
      <iframe src={pdf} title={file.name} className="h-[70dvh] w-full rounded border-0" />
      <a href={src} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block text-sm font-medium text-brand-600 underline md:hidden">Open full screen</a>
    </>
  );
}

function MoveDialog({ files, onClose, onMove }: { files: DriveFile[]; onClose: () => void; onMove: (to: Crumb) => void }) {
  const [path, setPath] = useState<Crumb[]>([{ id: 'root', name: 'My Drive' }]);
  const [folders, setFolders] = useState<DriveFile[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { busy, run } = useAction();
  const here = path[path.length - 1];

  useEffect(() => {
    let live = true;
    setFolders(null);
    setNext(null);
    setError(null);
    driveApi
      .list({ folder: here.id, folders: '1' })
      .then((r) => {
        if (!live) return;
        setFolders(r.files);
        setNext(r.next);
      })
      .catch((e) => live && setError((e as Error).message));
    return () => {
      live = false;
    };
  }, [here.id]);

  const targets = (folders ?? []).filter((f) => !files.some((x) => x.id === f.id)); // a folder can't go inside itself
  const showMore = () =>
    run(async () => {
      const r = await driveApi.list({ folder: here.id, folders: '1', page: next! });
      setFolders((x) => [...(x ?? []), ...r.files]);
      setNext(r.next);
    });

  return (
    <Modal
      open
      onClose={onClose}
      title={files.length === 1 ? `Move "${files[0].name}"` : `Move ${files.length} items`}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={() => onMove(here)}>Move to {here.name}</Button></>}
    >
      <Crumbs crumbs={path} onOpen={(id) => setPath((p) => p.slice(0, p.findIndex((c) => c.id === id) + 1))} />
      {error ? (
        <Empty title={error} />
      ) : !folders ? (
        <Spinner label="Loading…" />
      ) : (
        <div className="space-y-1">
          {targets.map((f) => (
            <button key={f.id} onClick={() => setPath((p) => [...p, { id: f.id, name: f.name }])} className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left hover:bg-brand-50">
              <Icon file={f} />
              <span className="min-w-0 flex-1 truncate">{f.name}</span>
              <ChevronRight className="h-4 w-4 text-ink-faint" />
            </button>
          ))}
          {!targets.length && <p className="py-4 text-center text-sm text-ink-faint">No folders inside {here.name}</p>}
          {next && <Button variant="secondary" size="sm" loading={busy} onClick={showMore}>Show more</Button>}
        </div>
      )}
    </Modal>
  );
}
