/** Coordinates are independent of the message's rendered text. */
export type BlobLocation = { page?: number; time?: number; line?: number };
export type BlobMention = BlobLocation & { owner: string; id: string; name?: string };
export type FileMention =
  | (BlobMention & { kind: 'blob' })
  | (BlobLocation & { kind: 'local'; path: string; name?: string })
  | { kind: 'environment'; href: string; name?: string };

// Only line is new in fragments for Wish URLs. Preserve legacy page/time parsing.
function location(params: URLSearchParams, other = new URLSearchParams()): BlobLocation | undefined {
  const lines = [...params.getAll('line'), ...other.getAll('line')];
  if (lines.length) {
    if (lines.length !== 1 || !lines[0] || /[^0-9]/.test(lines[0])) return;
    if (['page', 'time', 't'].some((key) => params.has(key) || other.has(key))) return;
    const line = Number(lines[0]);
    return Number.isSafeInteger(line) && line > 0 ? { line } : undefined;
  }
  const page = params.has('page') ? Number(params.get('page')) : undefined;
  const rawTime = params.get('time') ?? params.get('t');
  const time = rawTime === null ? undefined : Number(rawTime);
  if (page !== undefined && (!Number.isSafeInteger(page) || page < 1)) return;
  if (time !== undefined && (!Number.isFinite(time) || time < 0)) return;
  return { page, time };
}

/** Only explicit local paths and Wish references are intercepted. No I/O while rendering. */
export function parseFileMention(href: string): FileMention | undefined {
  try {
    if (/[\r\n\t]/.test(href)) return;
    // URL trims trailing ASCII controls/spaces. A line coordinate must not become valid by trimming.
    const trailingNoise = /[\u0000-\u0020]$/.test(href);
    decodeURI(href); // Reject invalid percent escapes, without decoding the file path twice.
    const aliases = href.replace(/\$%7B(WISH_[A-Z0-9_]+)%7D/gi, '${$1}');
    if (
      /^(?:wish:\/\/blob\/|\$\{?WISH_)/.test(aliases) &&
      /\$\{?WISH_(?:BLOB_ROOT|TMPDIR|WORKSPACE|BLOB_ID_[0-9A-Z]+|SESSION_ID_[0-9A-Z]+)\}?/.test(aliases)
    ) {
      return { kind: 'environment', href: aliases };
    }
    if (/^wish:\/\/blob\//i.test(href)) {
      const url = new URL(href);
      const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
      const position = location(url.searchParams, new URLSearchParams(url.hash.slice(1)));
      if (
        parts.length !== 2 ||
        !parts[0] ||
        /[\/\\\0]/.test(parts[0]) ||
        !/^[a-f0-9]{64}$/.test(parts[1]!) ||
        !position ||
        (position.line !== undefined && trailingNoise)
      )
        return;
      return { kind: 'blob', owner: parts[0], id: parts[1]!, ...position };
    }
    let value = href;
    let query: URLSearchParams | undefined;
    if (/^file:/i.test(value)) {
      const url = new URL(value);
      if (url.hostname && url.hostname !== 'localhost') return;
      value = `${url.pathname}${url.hash}`;
      query = url.searchParams;
    }
    if (!/^\/(?!\/)|^[a-z]:[\\/]/i.test(value)) return;
    const fragment = value.indexOf('#');
    const fragmentParams = new URLSearchParams(fragment >= 0 ? value.slice(fragment + 1) : '');
    const search = value.indexOf('?');
    if (!query && fragmentParams.has('line') && search >= 0 && search < fragment)
      query = new URLSearchParams(value.slice(search + 1, fragment));
    if (query?.has('line') && !fragmentParams.has('line')) return;
    const position = fragment >= 0 ? location(fragmentParams, query) : {};
    if (!position || (position.line !== undefined && trailingNoise)) return;
    const path = decodeURIComponent(fragment >= 0 ? value.slice(0, fragment) : value);
    if (path.includes('\0') || path.length > 16384 || /^\/api\//.test(path)) return;
    return { kind: 'local', path, ...position };
  } catch {
    return;
  }
}

export function blobMentionHref(mention: BlobMention): string {
  const url = new URL(`wish://blob/${encodeURIComponent(mention.owner)}/${mention.id}`);
  if (mention.page !== undefined) url.searchParams.set('page', String(mention.page));
  if (mention.time !== undefined) url.searchParams.set('time', String(mention.time));
  if (mention.line !== undefined) url.hash = `line=${mention.line}`;
  return url.href;
}

export function readBlobMention(value: unknown): BlobMention | undefined {
  if (!value || typeof value !== 'object') return;
  const item = value as Record<string, unknown>;
  if (typeof item.owner !== 'string' || typeof item.id !== 'string') return;
  if (Object.hasOwn(item, 'line') && (typeof item.line !== 'number' || item.t != null)) return;
  const mention = {
    owner: item.owner,
    id: item.id,
    ...(typeof item.name === 'string' ? { name: item.name } : {}),
    ...(item.page != null ? { page: Number(item.page) } : {}),
    ...(item.time != null ? { time: Number(item.time) } : {}),
    ...(typeof item.line === 'number' ? { line: item.line } : {}),
  };
  return parseFileMention(blobMentionHref(mention))?.kind === 'blob' ? mention : undefined;
}

/** Resolve only public variables supplied by the message owner's session. */
export function resolveEnvironmentMention(
  href: string,
  environment: Record<string, string>,
  owner: string,
): Exclude<FileMention, { kind: 'environment' }> | undefined {
  let missing = false;
  const expanded = href.replace(/\$\{([A-Z][A-Z0-9_]*)\}|\$([A-Z][A-Z0-9_]*)/g, (_, braced, plain) => {
    const key = braced ?? plain;
    if (
      !/^WISH_(?:BLOB_ROOT|TMPDIR|WORKSPACE|BLOB_ID_[0-9A-Z]+|SESSION_ID_[0-9A-Z]+)$/.test(key) ||
      typeof environment[key] !== 'string'
    ) {
      missing = true;
      return '';
    }
    const value = environment[key];
    return key === 'WISH_BLOB_ROOT' || key === 'WISH_TMPDIR' || key === 'WISH_WORKSPACE'
      ? encodeURI(value).replace(/[?#]/g, (c) => (c === '#' ? '%23' : '%3F'))
      : value;
  });
  if (missing) return;
  const bare = expanded.match(/^([a-f0-9]{64})(?:#(.*))?$/);
  if (bare) {
    const mention = parseFileMention(
      `wish://blob/${encodeURIComponent(owner)}/${bare[1]}${bare[2] ? '?' + bare[2] : ''}`,
    );
    return mention?.kind === 'blob' ? mention : undefined;
  }
  const parsed = parseFileMention(expanded);
  if (!parsed || parsed.kind === 'environment') return;
  if (parsed.kind === 'local' && environment.WISH_BLOB_ROOT) {
    const prefix = environment.WISH_BLOB_ROOT.replace(/\/$/, '') + '/';
    const id = parsed.path.startsWith(prefix) ? parsed.path.slice(prefix.length) : '';
    if (/^[a-f0-9]{64}$/.test(id)) {
      const coordinates = parsed.line === undefined ? { page: parsed.page, time: parsed.time } : { line: parsed.line };
      return { kind: 'blob', owner, id, ...coordinates };
    }
  }
  return parsed;
}
