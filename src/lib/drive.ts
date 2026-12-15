/**
 * Google Drive storage with the drive.file scope: Poditor can only see
 * files and folders it created itself.
 */
import { gfetch } from './google.ts';
import type { AppData } from './types.ts';

const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const FOLDER = 'application/vnd.google-apps.folder';
export const ROOT_FOLDER_NAME = 'Poditor Studio';
/** Lowercase name used in v0.2.1; renamed to the capitalized name on first use. */
const OLD_ROOT_FOLDER_NAME = 'poditor studio';
const DATA_FILE = 'poditor-data.json';

interface DriveFile {
  id: string;
  name: string;
  modifiedTime?: string;
  webViewLink?: string;
}

function q(value: string) {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

async function findOne(query: string): Promise<DriveFile | null> {
  const params = new URLSearchParams({
    q: `${query} and trashed = false`,
    fields: 'files(id,name,modifiedTime,webViewLink)',
    spaces: 'drive',
    pageSize: '1',
  });
  const res = await gfetch(`${API}/files?${params}`);
  const data = (await res.json()) as { files: DriveFile[] };
  return data.files[0] ?? null;
}

export async function ensureFolder(name: string, parentId?: string): Promise<string> {
  const parent = parentId ? ` and '${q(parentId)}' in parents` : " and 'root' in parents";
  const existing = await findOne(`name = '${q(name)}' and mimeType = '${FOLDER}'${parent}`);
  if (existing) return existing.id;
  const res = await gfetch(`${API}/files?fields=id`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, mimeType: FOLDER, parents: parentId ? [parentId] : undefined }),
  });
  return ((await res.json()) as DriveFile).id;
}

export async function getRootFolderId(): Promise<string> {
  const inRoot = ` and mimeType = '${FOLDER}' and 'root' in parents`;
  const current = await findOne(`name = '${q(ROOT_FOLDER_NAME)}'${inRoot}`);
  if (current) return current.id;
  const old = await findOne(`name = '${q(OLD_ROOT_FOLDER_NAME)}'${inRoot}`);
  if (old) {
    await gfetch(`${API}/files/${encodeURIComponent(old.id)}?fields=id`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: ROOT_FOLDER_NAME }),
    });
    return old.id;
  }
  return ensureFolder(ROOT_FOLDER_NAME);
}

function multipart(metadata: object, content: string, contentType: string): { body: string; boundary: string } {
  const boundary = `poditor${Math.random().toString(16).slice(2)}`;
  const body =
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\nContent-Type: ${contentType}; charset=UTF-8\r\n\r\n${content}\r\n--${boundary}--`;
  return { body, boundary };
}

/** Creates or overwrites a file by name inside a folder. */
export async function upsertFile(opts: {
  folderId: string;
  name: string;
  content: string;
  contentType: string;
  /** Set to convert on upload, e.g. to a Google Doc. */
  googleMimeType?: string;
  existingId?: string;
}): Promise<DriveFile> {
  const existing = opts.existingId
    ? { id: opts.existingId }
    : await findOne(`name = '${q(opts.name)}' and '${q(opts.folderId)}' in parents`);
  const meta: Record<string, unknown> = { name: opts.name };
  if (opts.googleMimeType) meta.mimeType = opts.googleMimeType;
  if (!existing) meta.parents = [opts.folderId];
  const { body, boundary } = multipart(meta, opts.content, opts.contentType);
  const url = existing
    ? `${UPLOAD}/files/${existing.id}?uploadType=multipart&fields=id,name,modifiedTime,webViewLink`
    : `${UPLOAD}/files?uploadType=multipart&fields=id,name,modifiedTime,webViewLink`;
  const res = await gfetch(url, {
    method: existing ? 'PATCH' : 'POST',
    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
    body,
  });
  return res.json() as Promise<DriveFile>;
}

export async function loadAppData(): Promise<AppData | null> {
  const root = await getRootFolderId();
  const file = await findOne(`name = '${DATA_FILE}' and '${q(root)}' in parents`);
  if (!file) return null;
  const res = await gfetch(`${API}/files/${file.id}?alt=media`);
  const data = (await res.json()) as AppData;
  return data?.version === 1 ? data : null;
}

export async function saveAppData(data: AppData): Promise<void> {
  const root = await getRootFolderId();
  await upsertFile({ folderId: root, name: DATA_FILE, content: JSON.stringify(data), contentType: 'application/json' });
}

export function folderUrl(id: string) {
  return `https://drive.google.com/drive/folders/${id}`;
}

export function docUrl(id: string) {
  return `https://docs.google.com/document/d/${id}/edit`;
}

/**
 * Moves Poditor's own data file (poditor-data.json, used before the database)
 * to the Drive trash, for "Delete my data". Exports stay. Returns true if a
 * file was found.
 */
export async function trashAppDataFile(): Promise<boolean> {
  const inRoot = ` and mimeType = '${FOLDER}' and 'root' in parents`;
  const root =
    (await findOne(`name = '${q(ROOT_FOLDER_NAME)}'${inRoot}`)) ?? (await findOne(`name = '${q(OLD_ROOT_FOLDER_NAME)}'${inRoot}`));
  if (!root) return false;
  const file = await findOne(`name = '${DATA_FILE}' and '${q(root.id)}' in parents`);
  if (!file) return false;
  await gfetch(`${API}/files/${encodeURIComponent(file.id)}?fields=id`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ trashed: true }),
  });
  return true;
}
