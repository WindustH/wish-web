import { absUrl } from '../../core/api/client.ts';

export function previewSubdomainBase(apiBase = absUrl('')): { url: URL; base: string } | null {
  try {
    const url = new URL(apiBase);
    const base = ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname) ? 'localhost' : url.hostname;
    if (/^[\d.]+$/.test(base) || base.includes(':')) return null;
    return { url, base };
  } catch {
    return null;
  }
}
