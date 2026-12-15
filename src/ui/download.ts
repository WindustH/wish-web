import { absUrl, apiFetch, grantUrl, needsAccessToken } from '../core/api/client.ts';
import { mediaPlayback } from '../core/api/endpoints.ts';
import {
  isAndroidApp,
  isNativeApp,
  saveAndroidDownload,
  saveNativePackage,
  type DownloadProgress,
} from '../platform/native.ts';
import { startActivity, toast } from './toast.ts';
import { describeError } from '../core/i18n/errorMessages.ts';
import { tr } from '../core/i18n/tr.ts';
import { fmtBytes } from '../core/util/fmt.ts';

function downloading(filename: string, size?: number) {
  const activity = startActivity(filename, 'download', tr('正在准备下载…', 'Preparing download…'));
  let updated = -Infinity;
  const progress: DownloadProgress = (received, total) => {
    const now = performance.now();
    if (received && now - updated < 150 && received !== total) return;
    if (received) updated = now;
    const bytes = total > 0 ? total : size;
    const known = bytes && bytes >= received;
    const amount = known ? `${fmtBytes(received)} / ${fmtBytes(bytes)}` : fmtBytes(received);
    const saving = known && received === bytes;
    activity.update(
      known ? Math.floor((100 * received) / bytes) : null,
      (saving ? tr('正在保存', 'Saving') : tr('正在下载', 'Downloading')) + ' · ' + amount,
    );
  };
  return { progress, finish: activity.finish };
}

/** Count each decoded chunk on its way into the browser's blob, without retaining a second copy. */
async function readFile(url: string, progress: DownloadProgress, signal?: AbortSignal) {
  const response = await apiFetch(url, { signal });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  if (!response.body || typeof TransformStream === 'undefined') return response.blob();
  const encoding = response.headers.get('content-encoding');
  const total = encoding && encoding !== 'identity' ? 0 : Number(response.headers.get('content-length'));
  let received = 0;
  progress(0, total);
  const stream = response.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        received += chunk.byteLength;
        progress(received, total);
        controller.enqueue(chunk);
      },
    }),
  );
  return new Response(stream, { headers: { 'content-type': response.headers.get('content-type') || '' } }).blob();
}

/** Backend links require management headers, so a plain anchor isn't sufficient. */
export async function downloadApiFile(event: MouseEvent, url: string, filename: string, size?: number) {
  if (!needsAccessToken(url)) return;
  event.preventDefault();
  await saveApiFile(url, filename, { size });
}

export async function saveApiFile(
  url: string,
  filename: string,
  { signal, size }: { signal?: AbortSignal; size?: number } = {},
) {
  if (signal?.aborted) return;
  if (!needsAccessToken(url)) {
    saveUrl(url, filename);
    return;
  }
  const { progress, finish } = downloading(filename, size);
  try {
    if (isAndroidApp()) {
      const prefix = absUrl('/sessions/');
      const file = url.startsWith(prefix) && /^([a-f0-9-]{36})\/blobs\/([a-f0-9]{64})$/i.exec(url.slice(prefix.length));
      if (!file) throw new Error(tr('无效的文件下载地址', 'Invalid file download address'));
      // Mint a fresh single-file read grant. The OS writer never receives the account token
      // or a WebView blob URL, and never needs the whole file in memory.
      const { path } = await mediaPlayback(file[1]!, file[2]!, { signal });
      if (signal?.aborted || absUrl('/sessions/') !== prefix) return;
      if (path.split('?')[0] !== `/sessions/${file[1]}/blobs/${file[2]}`)
        throw new Error(tr('下载地址与文件不匹配', 'Download does not match the selected file'));
      const location = await saveAndroidDownload(grantUrl(path), filename, 'blob', progress);
      if (location) finish({ text: tr('文件已保存', 'File saved'), detail: location, tone: 'success' });
      return;
    }
    const blob = await readFile(url, progress, signal);
    if (signal?.aborted) return;
    saveBlob(blob, filename);
    finish({ text: tr('已交给浏览器保存', 'Sent to browser for saving'), detail: filename, tone: 'success' });
  } catch (error) {
    if (!signal?.aborted)
      finish({
        text: tr('下载失败', 'Download failed'),
        detail: filename + ' · ' + describeError(error).message,
        tone: 'error',
      });
  } finally {
    finish();
  }
}

/** Saves what is in memory as a file download. */
export function saveBlob(blob: Blob, filename: string) {
  const objectUrl = URL.createObjectURL(blob);
  saveUrl(objectUrl, filename);
  setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
}

function saveUrl(url: string, filename: string) {
  const link = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.append(link);
  link.click();
  link.remove();
}

/** The signed HTTPS or loopback URL lets the download manager stream the file directly. */
export async function savePackage(url: string, filename: string) {
  if (
    isNativeApp() &&
    !(
      /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
    )
  ) {
    const { progress, finish } = downloading(filename);
    try {
      const location = await saveNativePackage(url, filename, progress);
      if (!location) return null;
      finish({ text: tr('已保存 ZIP', 'ZIP saved'), detail: location, tone: 'success' });
      return 'saved' as const;
    } finally {
      finish();
    }
  }
  saveUrl(url, filename);
  toast(tr('已开始下载 ZIP', 'ZIP download started'), { detail: filename, icon: 'download' });
  return 'started' as const;
}
