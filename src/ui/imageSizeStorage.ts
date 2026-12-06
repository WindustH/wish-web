import { cfg } from '../core/config.ts';
import { getConnectionScope, isApiUrl } from '../core/api/client.ts';
import { tryPlatform, type StorageAdapter } from '../platform/index.ts';

export interface ImageSizeIdentity {
  /** Original media metadata/ETag, or the ETag of the exact resized response. */
  version?: string;
  /** Only when the caller knows the blob is content-addressed, not a local link. */
  immutable?: boolean;
  previewWidth?: 384 | 768 | 1536;
}
export type ImageSize = readonly [number, number];

const STORE = 'image.sizes.v1';
const MAX_ENTRIES = 192; // All accounts and representations together.
const MAX_TEXT = 56_000;
const uuid = '[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}';
const blob = '[a-f0-9]{64}';
const account = 'account:[a-f0-9]{32}';
const version = '(?:immutable|file-[0-9]{1,20}-[0-9]{1,39}|image-[a-f0-9]{64})';
const apiPath = new RegExp(`/sessions/(${uuid})/blobs/(${blob})$`);
const savedKey = new RegExp(
  `^(?:${account}|default)/${uuid}/${blob}/${version}/(?:original|preview-(?:384|768|1536))$`,
);
const accountScope = new RegExp(`^${account}$`);
const checkedSize = ([w, h]: ImageSize) =>
  Number.isInteger(w) && Number.isInteger(h) && w > 0 && h > 0 && w <= 1e6 && h <= 1e6;

export function storedImageKey(src: string, preview: boolean, identity?: ImageSizeIdentity) {
  if (!identity || !isApiUrl(src)) return;
  const scope = getConnectionScope();
  const owner = scope === cfg.api.baseUrl ? 'default' : accountScope.test(scope) ? scope : undefined;
  if (!owner || (preview && !identity.previewWidth)) return;
  const url = new URL(src, globalThis.location?.href);
  if (url.search || url.hash) return; // Canonical blob URLs only; never grants, object URLs or external sources.
  const match = apiPath.exec(url.pathname);
  if (!match) return;
  const [, session, id] = match;
  const tag = identity.immutable ? 'immutable' : sourceVersion(id!, identity.version);
  if (tag) return `${owner}/${session}/${id}/${tag}/${preview ? `preview-${identity.previewWidth}` : 'original'}`;
}
function sourceVersion(id: string, value?: string) {
  if (!value || value.length > 128) return;
  const tag = value.replace(/^"(.*)"$/, '$1');
  if (/^image-[a-f0-9]{64}$/.test(tag)) return tag;
  if (!tag.startsWith(`${id}-`)) return;
  const suffix = tag.slice(id.length + 1);
  if (/^[0-9]{1,20}-[0-9]{1,39}$/.test(suffix)) return `file-${suffix}`;
}

let adapter: StorageAdapter | undefined;
let entries = new Map<string, ImageSize>();
const pending = new Map<string, ImageSize>();
let timer: ReturnType<typeof setTimeout> | undefined;
function read(storage?: StorageAdapter): Map<string, ImageSize> {
  try {
    const text = storage?.get(STORE);
    if (!text || text.length > MAX_TEXT) return new Map();
    const value: unknown = JSON.parse(text);
    if (!Array.isArray(value)) return new Map();
    return new Map(
      value
        .slice(-MAX_ENTRIES)
        .filter(
          (record) =>
            Array.isArray(record) &&
            record.length === 2 &&
            typeof record[0] === 'string' &&
            savedKey.test(record[0]) &&
            Array.isArray(record[1]) &&
            record[1].length === 2 &&
            checkedSize(record[1] as unknown as ImageSize),
        ),
    );
  } catch {
    return new Map();
  }
}
function put(map: Map<string, ImageSize>, key: string, value: ImageSize) {
  map.delete(key);
  map.set(key, value);
  if (map.size > MAX_ENTRIES) map.delete(map.keys().next().value!);
}
function flush() {
  clearTimeout(timer);
  timer = undefined;
  if (!adapter || !pending.size) return;
  try {
    // Merge only this tab's changes rather than overwrite newer entries from another tab.
    const merged = read(adapter);
    for (const [key, size] of pending) put(merged, key, size);
    adapter.set(STORE, JSON.stringify([...merged]));
    entries = merged;
  } catch {
    // Optional cache; a failed write cannot affect loading.
  } finally {
    pending.clear();
  }
}
function ensureAdapter() {
  const current = tryPlatform('storage') ?? undefined;
  if (adapter === current) return;
  if (adapter) flush();
  adapter = current;
  entries = read(adapter);
}
export function readStoredImageSize(key: string) {
  ensureAdapter();
  return entries.get(key);
}
export function storeImageSize(key: string, size: ImageSize) {
  if (!checkedSize(size) || !savedKey.test(key)) return;
  ensureAdapter();
  if (!adapter) return;
  const old = entries.get(key);
  if (old?.[0] === size[0] && old[1] === size[1]) return;
  put(entries, key, size);
  put(pending, key, size);
  timer ??= setTimeout(flush, 300);
}
if (typeof window !== 'undefined') window.addEventListener('pagehide', flush);
