import { api, ApiError } from './api';

export const FOLDER = 'application/vnd.google-apps.folder';
/** Cloudflare accepts request bodies up to 100 MB. */
export const MAX_UPLOAD = 100 * 1024 * 1024;

export interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
  webViewLink?: string;
  shortcutDetails?: { targetId: string; targetMimeType: string };
  capabilities?: { canRename?: boolean; canTrash?: boolean; canUntrash?: boolean; canMoveItemWithinDrive?: boolean; canDownload?: boolean; canCopy?: boolean; canAddChildren?: boolean };
}
export interface DriveStatus {
  configured: boolean;
  connected: boolean;
  email: string | null;
  connected_at: string | null;
  connected_by: string | null;
}

/** Send a file's bytes as they are (api() only sends JSON). */
async function send(path: string, body: Blob, type: string): Promise<DriveFile> {
  const res = await fetch(`/api${path}`, { method: 'POST', body, headers: { 'Content-Type': type }, credentials: 'same-origin' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, (data as { error?: string }).error || `Upload failed (${res.status})`);
  return data as DriveFile;
}

export const driveApi = {
  list: (params: Record<string, string>) => api<{ files: DriveFile[]; next: string | null }>(`/drive/files?${new URLSearchParams(params)}`),
  path: (id: string) => api<{ id: string; name: string }[]>(`/drive/path/${id}`),
  createFolder: (name: string, parent: string) => api<DriveFile>('/drive/folders', { body: { name, parent } }),
  rename: (id: string, name: string) => api<DriveFile>(`/drive/files/${id}`, { method: 'PATCH', body: { name } }),
  move: (id: string, parent: string) => api<DriveFile>(`/drive/files/${id}`, { method: 'PATCH', body: { parent } }),
  copy: (id: string) => api<DriveFile>(`/drive/files/${id}/copy`, { body: {} }),
  trash: (id: string) => api(`/drive/files/${id}/trash`, { body: {} }),
  restore: (id: string) => api(`/drive/files/${id}/restore`, { body: {} }),
  upload: (file: File, folder: string) => {
    if (file.size > MAX_UPLOAD) throw new Error(`${file.name} is over 100 MB. Upload it in Google Drive instead.`);
    return send(`/drive/upload?${new URLSearchParams({ name: file.name, folder })}`, file, file.type || 'application/octet-stream');
  },
  saveInvoice: (id: string, pdf: Blob) => send(`/drive/invoices/${id}`, pdf, 'application/pdf'),
};

/** A shortcut stands for the file or folder it points to when opened, previewed or downloaded. */
export const target = (f: DriveFile): DriveFile => (f.shortcutDetails ? { ...f, id: f.shortcutDetails.targetId, mimeType: f.shortcutDetails.targetMimeType } : f);

const GOOGLE_TYPE = 'application/vnd.google-apps.';
const EXPORTABLE = ['document', 'spreadsheet', 'presentation', 'drawing'];
export const canDownload = (f: DriveFile) => {
  const m = target(f).mimeType;
  return f.capabilities?.canDownload !== false && (!m.startsWith(GOOGLE_TYPE) || EXPORTABLE.includes(m.slice(GOOGLE_TYPE.length)));
};

export type PreviewKind = 'pdf' | 'image' | 'video' | 'audio' | 'text' | 'picture';
/** How to show a file. 'picture' is Google's image of the first page. Keep in step with /view in worker/drive.ts. */
export function previewKind(mime: string): PreviewKind {
  if (mime === 'application/pdf' || (mime.startsWith(GOOGLE_TYPE) && EXPORTABLE.includes(mime.slice(GOOGLE_TYPE.length)))) return 'pdf';
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  if (/^text\/|^application\/(json|xml|javascript|x-javascript|sql|x-sh|x-yaml)$/.test(mime)) return 'text';
  return 'picture';
}

/** Open in Google Drive as the connected account, not whichever account the browser signed in to first. */
export function driveLink(url: string, email: string | null) {
  const u = new URL(url);
  if (email) u.searchParams.set('authuser', email);
  return u.href;
}

export function fileSize(size?: string) {
  if (!size) return '';
  const n = Number(size);
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${Math.round(n / 1024)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(1)} GB`;
}
