import { replyReferenceId, type ReplyReference } from '../../core/replyReferences.ts';

export type PickerTheme = {
  accent: string;
  fill: string;
  ring: string;
  tipBg: string;
  tipFg: string;
  tipBorder: string;
  tipShadow: string;
};

export type PageControlState = {
  label: string;
  tag: string;
  type?: string;
  value: string;
};

export type PageStateSnapshot = {
  title: string;
  url: string;
  viewport: { width: number; height: number };
  scroll: { x: number; y: number; maxX: number; maxY: number; percent: number };
  selection?: string;
  headings: string[];
  status: string[];
  controls: PageControlState[];
  text: string;
  errors: string[];
};

export type PageElementSnapshot = {
  selector: string;
  tag: string;
  attrs: Record<string, string>;
  value?: string;
  rect: { x: number; y: number; width: number; height: number };
  styles: {
    display: string;
    position: string;
    color: string;
    backgroundColor: string;
    fontSize: string;
    overflow: string;
    zIndex: string;
    opacity: string;
  };
  text: string;
  html: string;
};

export type PagePickResult = {
  state?: PageStateSnapshot;
  element: PageElementSnapshot;
};

function targetOrigin(frame: HTMLIFrameElement, embedded: boolean): string {
  if (embedded) return '*';
  try {
    return new URL(frame.src).origin;
  } catch {
    return '*';
  }
}

function matchesFrame(event: MessageEvent, frame: HTMLIFrameElement, embedded: boolean): boolean {
  if (event.source !== frame.contentWindow) return false;
  if (embedded) return true;
  const origin = targetOrigin(frame, false);
  return origin === '*' || event.origin === origin;
}

export function readPickerTheme(): PickerTheme {
  const root = typeof document !== 'undefined' ? document.documentElement : null;
  const dark = root?.dataset.theme === 'dark';
  const style = root && typeof getComputedStyle === 'function' ? getComputedStyle(root) : null;
  const token = (name: string, fallback: string) => style?.getPropertyValue(name).trim() || fallback;
  return {
    accent: token('--accent', dark ? '#df947a' : '#a64a33'),
    fill: token('--selection', dark ? 'rgb(223 148 122 / 26%)' : 'rgb(166 74 51 / 18%)'),
    ring: dark ? 'rgb(0 0 0 / 38%)' : 'rgb(255 255 255 / 60%)',
    tipBg: token('--bg-overlay', dark ? '#2a2a2a' : '#ffffff'),
    tipFg: token('--fg', dark ? '#e8e8e8' : '#2e2d2a'),
    tipBorder: token('--line-strong', dark ? '#4a4a4a' : '#c1bcb4'),
    tipShadow: token(
      '--shadow-menu',
      dark
        ? '0 4px 12px rgb(0 0 0 / 18%), 0 1px 2px rgb(0 0 0 / 14%)'
        : '0 4px 12px rgb(31 35 28 / 8%), 0 1px 2px rgb(31 35 28 / 6%)',
    ),
  };
}

export function updateElementPickTheme(frame: HTMLIFrameElement, embedded: boolean): void {
  try {
    frame.contentWindow?.postMessage(
      { type: 'wish-pick-theme', theme: readPickerTheme() },
      targetOrigin(frame, embedded),
    );
  } catch {
    // Frame may already be unloaded.
  }
}

export function requestPageState(
  frame: HTMLIFrameElement,
  embedded: boolean,
  signal?: AbortSignal,
): Promise<PageStateSnapshot> {
  return new Promise((resolve, reject) => {
    const guest = frame.contentWindow;
    if (!guest) {
      reject(new Error('Page is unavailable'));
      return;
    }
    if (signal?.aborted) {
      reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
      return;
    }
    const channel = new MessageChannel();
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('Timed out reading page state'));
    }, 6000);
    const onAbort = () => {
      cleanup();
      reject(signal?.reason ?? new DOMException('Aborted', 'AbortError'));
    };
    const cleanup = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      channel.port1.onmessage = null;
      channel.port1.close();
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    channel.port1.onmessage = (event) => {
      cleanup();
      const data = event.data as { state?: PageStateSnapshot; error?: string } | null;
      if (data?.state) resolve(data.state);
      else reject(new Error(data?.error || 'Could not read page state'));
    };
    guest.postMessage({ type: 'wish-page-state' }, targetOrigin(frame, embedded), [channel.port2]);
  });
}

export function startElementPick(
  frame: HTMLIFrameElement,
  embedded: boolean,
  handlers: {
    onPicked: (result: PagePickResult) => void;
    onCancel: (error?: string) => void;
  },
): () => void {
  const guest = frame.contentWindow;
  if (!guest) {
    handlers.onCancel('Page is unavailable');
    return () => {};
  }
  const origin = targetOrigin(frame, embedded);
  let active = true;
  const receive = (event: MessageEvent) => {
    if (!active || !matchesFrame(event, frame, embedded)) return;
    const type = event.data?.type;
    if (type === 'wish-page-picked' && event.data?.element) {
      stop(false);
      handlers.onPicked({ state: event.data.state, element: event.data.element });
    } else if (type === 'wish-pick-cancel') {
      stop(false);
      handlers.onCancel(typeof event.data.error === 'string' ? event.data.error : undefined);
    }
  };
  const stop = (notifyFrame = true) => {
    if (!active) return;
    active = false;
    window.removeEventListener('message', receive);
    if (notifyFrame) {
      try {
        frame.contentWindow?.postMessage({ type: 'wish-pick-stop' }, origin);
      } catch {
        // Frame may already be unloaded.
      }
    }
  };
  window.addEventListener('message', receive);
  guest.postMessage({ type: 'wish-pick-start', theme: readPickerTheme() }, origin);
  return () => stop(true);
}

function clipText(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

function formatStateSummary(state: PageStateSnapshot): string[] {
  const lines: string[] = [];
  if (state.title) lines.push(`Title: ${state.title}`);
  if (state.url) lines.push(`URL: ${state.url}`);
  lines.push(
    `Viewport: ${state.viewport.width}×${state.viewport.height} · Scroll: ${state.scroll.percent}% (${state.scroll.y}/${state.scroll.maxY}px)`,
  );
  if (state.status.length) lines.push(`Status: ${state.status.join(' | ')}`);
  if (state.headings.length) lines.push(`Headings: ${state.headings.join(' / ')}`);
  if (state.selection) lines.push(`Selection: ${state.selection}`);
  if (state.controls.length) {
    lines.push('Controls:');
    for (const control of state.controls) {
      const kind = control.type ? `${control.tag}[${control.type}]` : control.tag;
      lines.push(`- ${control.label} (${kind}): ${control.value || '(empty)'}`);
    }
  }
  if (state.errors.length) {
    lines.push('Runtime errors:');
    for (const err of state.errors) lines.push(`- ${err}`);
  }
  if (state.text) lines.push(`Visible text:\n${state.text}`);
  return lines;
}

export function formatPageState(state: PageStateSnapshot, name?: string): { label: string; text: string } {
  const base = name || state.title || state.url || 'Page';
  const suffix = state.scroll.maxY > 0 ? `${state.scroll.percent}%` : state.url && state.url !== '/' ? state.url : '';
  const label = clipText(suffix ? `${base} · ${suffix}` : `${base} · state`, 72);
  const text = clipText(formatStateSummary(state).join('\n'), 15000);
  return { label, text };
}

export function formatPickedElement(result: PagePickResult, name?: string): { label: string; text: string } {
  const { element, state } = result;
  const target = element.selector || `<${element.tag}>`;
  const base = name || state?.title || 'Page';
  const label = clipText(`${base} · ${target}`, 72);
  const lines: string[] = [];
  lines.push(`Element: ${target} (<${element.tag}>)`);
  lines.push(`Rect: x=${element.rect.x}, y=${element.rect.y}, ${element.rect.width}×${element.rect.height}px`);
  const attrEntries = Object.entries(element.attrs);
  if (attrEntries.length) {
    lines.push(`Attributes: ${attrEntries.map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(' ')}`);
  }
  if (element.value !== undefined) lines.push(`Value: ${element.value}`);
  const styleParts = [
    `display=${element.styles.display}`,
    element.styles.position !== 'static' ? `position=${element.styles.position}` : '',
    `fontSize=${element.styles.fontSize}`,
    `color=${element.styles.color}`,
    element.styles.backgroundColor && element.styles.backgroundColor !== 'rgba(0, 0, 0, 0)'
      ? `bg=${element.styles.backgroundColor}`
      : '',
    element.styles.overflow && element.styles.overflow !== 'visible' ? `overflow=${element.styles.overflow}` : '',
    element.styles.zIndex && element.styles.zIndex !== 'auto' ? `zIndex=${element.styles.zIndex}` : '',
    element.styles.opacity && element.styles.opacity !== '1' ? `opacity=${element.styles.opacity}` : '',
  ].filter(Boolean);
  if (styleParts.length) lines.push(`Styles: ${styleParts.join(', ')}`);
  if (element.text) lines.push(`Text: ${element.text}`);
  if (element.html) lines.push(`HTML: ${element.html}`);
  if (state) {
    lines.push('');
    lines.push(
      `Page: ${state.url || '/'} · Viewport ${state.viewport.width}×${state.viewport.height} · Scroll ${state.scroll.percent}%`,
    );
    if (state.status.length) lines.push(`Status: ${state.status.join(' | ')}`);
    if (state.errors.length) {
      lines.push('Runtime errors:');
      for (const err of state.errors) lines.push(`- ${err}`);
    }
  }
  return { label, text: clipText(lines.join('\n'), 15000) };
}

export function buildPageReference(opts: {
  session: string;
  blob?: string;
  fileName?: string;
  label: string;
  text: string;
}): ReplyReference {
  return {
    id: replyReferenceId(),
    session: opts.session,
    source: 'webpage',
    blob: opts.blob,
    fileName: opts.fileName,
    label: opts.label,
    text: opts.text,
  };
}
