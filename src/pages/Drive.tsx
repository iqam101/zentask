import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ChevronRight, Download, ExternalLink, File as FileIcon, FileImage, FileSpreadsheet, FileText, Folder, FolderInput, FolderPlus, Pencil, RotateCcw, Search, Trash2, Upload, X,
} from 'lucide-react';
import { useApi } from '@/lib/hooks';
import { fmtDate } from '@/lib/format';
import { FOLDER, driveApi, fileSize, type DriveFile, type DriveStatus } from '@/lib/drive';
import { Button, Card, Empty, Field, Input, Modal, PageHeader, Spinner, Tabs, cx, useAction, useToast } from '@/components/ui';

type View = 'files' | 'recent' | 'shared' | 'trash';
type Crumb = { id: string; name: string };

const isFolder = (f: DriveFile) => f.mimeType === FOLDER;

function Icon({ file }: { file: DriveFile }) {
  const m = file.mimeType;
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
        <Browser />
      )}
    </div>
  );
}

function Browser() {
  const [params, setParams] = useSearchParams();
  const folder = params.get('folder') || 'root';
  const view = (params.get('view') as View) || 'files';
  const query = params.get('q') || '';
  const [text, setText] = useState(query);
  const [files, setFiles] = useState<DriveFile[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const [crumbs, setCrumbs] = useState<Crumb[]>([]);
  const [naming, setNaming] = useState<{ file?: DriveFile; name: string } | null>(null);
  const [moving, setMoving] = useState<DriveFile | null>(null);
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
        const r = await driveApi.list({ ...(query ? { q: query } : view === 'files' ? { folder } : { view }), ...(page ? { page } : {}) });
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
    [folder, view, query, toast],
  );

  useEffect(() => {
    setFiles(null);
    setNext(null);
    setError(null);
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

  const open = (id: string) => setParams(id === 'root' ? {} : { folder: id });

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

  const trash = (f: DriveFile) => {
    if (!window.confirm(`Move "${f.name}" to Google's trash?${isFolder(f) ? ' Everything inside it goes too.' : ''} You can restore it from the Trash tab for 30 days.`)) return;
    run(async () => {
      await driveApi.trash(f.id);
      load();
    }, 'Moved to trash');
  };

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
        onChange={(v) => setParams(v === 'files' ? {} : { view: v })}
        tabs={[
          { value: 'files', label: 'My Drive' },
          { value: 'recent', label: 'Recent' },
          { value: 'shared', label: 'Shared with me' },
          { value: 'trash', label: 'Trash' },
        ]}
      />

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <form
          className="relative min-w-[200px] flex-1"
          onSubmit={(e) => {
            e.preventDefault();
            setParams(text.trim() ? { q: text.trim() } : {});
          }}
        >
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" />
          <Input className="pl-9 pr-9" placeholder="Search file names, then press Enter" aria-label="Search Google Drive" value={text} onChange={(e) => setText(e.target.value)} />
          {query && (
            <button type="button" onClick={() => setParams({})} aria-label="Clear search" className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-ink-faint hover:text-ink"><X className="h-4 w-4" /></button>
          )}
        </form>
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

      <Card className={cx('overflow-hidden', dragging && 'ring-2 ring-brand-500')}>
        {error ? (
          <Empty title={error}><button className="font-medium text-brand-600 underline" onClick={() => load()}>Try again</button></Empty>
        ) : !files ? (
          <Spinner />
        ) : !files.length ? (
          <Empty title={query ? 'No files match' : view === 'trash' ? 'Trash is empty' : 'Nothing here yet'}>{inFolder && 'Drop files here or use Upload.'}</Empty>
        ) : (
          <div className="divide-y divide-[#efecf1]">
            {files.map((f) => (
              <div key={f.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 hover:bg-[#f5f3f6]/60">
                <Icon file={f} />
                <div className="min-w-0 flex-1">
                  {isFolder(f) && view !== 'trash' ? (
                    <button onClick={() => open(f.id)} className="block max-w-full truncate text-left font-medium hover:text-brand-600">{f.name}</button>
                  ) : f.webViewLink && view !== 'trash' ? (
                    <a href={f.webViewLink} target="_blank" rel="noopener noreferrer" className="block truncate font-medium hover:text-brand-600">{f.name}</a>
                  ) : (
                    <span className="block truncate font-medium">{f.name}</span>
                  )}
                  <div className="text-xs text-ink-faint">{[f.modifiedTime && fmtDate(f.modifiedTime), fileSize(f.size)].filter(Boolean).join(' · ')}</div>
                </div>
                <div className="flex shrink-0">
                  {view === 'trash' ? (
                    f.capabilities?.canUntrash !== false && (
                      <Button size="sm" variant="secondary" disabled={busy} icon={<RotateCcw className="h-3.5 w-3.5" />} onClick={() => run(async () => { await driveApi.restore(f.id); load(); }, 'Restored')}>Restore</Button>
                    )
                  ) : (
                    <>
                      {f.webViewLink && <a href={f.webViewLink} target="_blank" rel="noopener noreferrer" title="Open in Google Drive" aria-label={`Open ${f.name} in Google Drive`} className="hidden rounded-lg p-2 text-ink-soft hover:bg-brand-50 sm:block"><ExternalLink className="h-4 w-4" /></a>}
                      {!isFolder(f) && f.capabilities?.canDownload !== false && <a href={`/api/drive/files/${f.id}/download`} title="Download" aria-label={`Download ${f.name}`} className="rounded-lg p-2 text-ink-soft hover:bg-brand-50"><Download className="h-4 w-4" /></a>}
                      {f.capabilities?.canRename !== false && <Button size="icon" variant="ghost" title="Rename" aria-label={`Rename ${f.name}`} onClick={() => setNaming({ file: f, name: f.name })}><Pencil className="h-4 w-4" /></Button>}
                      {f.capabilities?.canMoveItemWithinDrive !== false && <Button size="icon" variant="ghost" title="Move" aria-label={`Move ${f.name}`} onClick={() => setMoving(f)}><FolderInput className="h-4 w-4" /></Button>}
                      {f.capabilities?.canTrash !== false && <Button size="icon" variant="ghost" title="Move to trash" aria-label={`Move ${f.name} to trash`} disabled={busy} onClick={() => trash(f)}><Trash2 className="h-4 w-4 text-red-500" /></Button>}
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
      {next && <div className="mt-3 flex justify-center"><Button variant="secondary" loading={more} onClick={() => load(next)}>Show more</Button></div>}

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
      {moving && <MoveDialog file={moving} onClose={() => setMoving(null)} onMoved={() => { setMoving(null); load(); }} />}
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

function MoveDialog({ file, onClose, onMoved }: { file: DriveFile; onClose: () => void; onMoved: () => void }) {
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
      title={`Move "${file.name}"`}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={busy} onClick={async () => { if (await run(() => driveApi.move(file.id, here.id), `Moved to ${here.name}`)) onMoved(); }}>Move to {here.name}</Button></>}
    >
      <Crumbs crumbs={path} onOpen={(id) => setPath((p) => p.slice(0, p.findIndex((c) => c.id === id) + 1))} />
      {error ? (
        <Empty title={error} />
      ) : !folders ? (
        <Spinner />
      ) : (
        <div className="space-y-1">
          {/* A folder can't go inside itself. */}
          {folders.filter((f) => f.id !== file.id).map((f) => (
            <button key={f.id} onClick={() => setPath((p) => [...p, { id: f.id, name: f.name }])} className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left hover:bg-brand-50">
              <Icon file={f} />
              <span className="min-w-0 flex-1 truncate">{f.name}</span>
              <ChevronRight className="h-4 w-4 text-ink-faint" />
            </button>
          ))}
          {!folders.some((f) => f.id !== file.id) && <p className="py-4 text-center text-sm text-ink-faint">No folders inside {here.name}</p>}
          {next && <Button variant="secondary" size="sm" loading={busy} onClick={showMore}>Show more</Button>}
        </div>
      )}
    </Modal>
  );
}
