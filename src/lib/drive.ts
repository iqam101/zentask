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
  capabilities?: { canRename?: boolean; canTrash?: boolean; canUntrash?: boolean; canMoveItemWithinDrive?: boolean; canDownload?: boolean; canAddChildren?: boolean };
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
  trash: (id: string) => api(`/drive/files/${id}/trash`, { body: {} }),
  restore: (id: string) => api(`/drive/files/${id}/restore`, { body: {} }),
  upload: (file: File, folder: string) => {
    if (file.size > MAX_UPLOAD) throw new Error(`${file.name} is over 100 MB. Upload it in Google Drive instead.`);
    return send(`/drive/upload?${new URLSearchParams({ name: file.name, folder })}`, file, file.type || 'application/octet-stream');
  },
  saveInvoice: (id: string, pdf: Blob) => send(`/drive/invoices/${id}`, pdf, 'application/pdf'),
};

export function fileSize(size?: string) {
  if (!size) return '';
  const n = Number(size);
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${Math.round(n / 1024)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(1)} GB`;
}
