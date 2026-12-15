// Restty shares Wish's existing PTY connection, replay boundary and input queue.
import type { ITheme } from '@xterm/xterm';
import { terminalColorNames } from '../../ui/terminalTheme.ts';
import fontUrl from '../../generated/fonts/MapleMono-NF-CN-Regular.ttf.deflate?url';

let decodedFont: Promise<Uint8Array<ArrayBuffer>> | undefined;
let fontExpiry: ReturnType<typeof setTimeout> | undefined;
async function loadTerminalFont() {
  clearTimeout(fontExpiry);
  const font = (decodedFont ??= decodeTerminalFont());
  try {
    const bytes = await font;
    // Share the decode across mounts, then release the cache while the terminal is idle.
    clearTimeout(fontExpiry);
    fontExpiry = setTimeout(() => {
      decodedFont = undefined;
    }, 60_000);
    return bytes;
  } catch (error) {
    if (decodedFont === font) decodedFont = undefined;
    throw error;
  }
}

async function decodeTerminalFont() {
  const response = await fetch(fontUrl);
  if (!response.ok || !response.body) throw new Error(`Maple Mono: HTTP ${response.status}`);
  const stream = response.body.pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export interface TerminalView {
  readonly cols: number;
  readonly rows: number;
  readonly backend?: string;
  fit(): void;
  refresh?(): void;
  setPaused?(paused: boolean): void;
  focus(): void;
  reset(): void | Promise<void>;
  write(bytes: Uint8Array): Promise<void>;
  configure(size: number, theme: ITheme): void;
  dispose(): void;
}

export async function gpuTerminal(
  host: HTMLElement,
  size: number,
  theme: ITheme,
  input: (bytes: Uint8Array) => void,
  resized: () => void,
): Promise<TerminalView> {
  const palette = (t: ITheme) => terminalColorNames.slice(4).map((name) => t[name]!);
  // Select exports inside the import so Vite can omit restty's bundled theme catalog.
  const [{ Restty, parseGhosttyTheme }, font] = await Promise.all([
    import('restty').then(({ Restty, parseGhosttyTheme }) => ({ Restty, parseGhosttyTheme })),
    loadTerminalFont(),
  ]);
  const colors = (t: ITheme) =>
    parseGhosttyTheme(
      [
        'background = ' + t.background,
        'foreground = ' + t.foreground,
        'cursor-color = ' + t.cursor,
        'selection-background = ' + t.selectionBackground,
        ...palette(t).map((hex, i) => 'palette = ' + i + '=' + hex),
      ].join('\n'),
    );
  const encoder = new TextEncoder();
  let cols = 80,
    rows = 24,
    decoder = new TextDecoder(),
    receive: ((text: string) => void) | undefined;
  let parsing = false;
  const term = new Restty({
    root: host,
    surface: {
      autoInit: false,
      shortcuts: false,
      searchUi: false,
      defaultContextMenu: false,
      createInitialPane: { focus: false },
    },
    terminal: {
      autoResize: false,
      fonts: [{ data: font, name: 'Maple Mono NF CN' }],
      fontSize: size,
      theme: colors(theme),
      showResizeOverlay: false,
    },
    services: {
      ptyTransport: {
        connect({ callbacks }) {
          receive = callbacks.onData;
          callbacks.onConnect?.();
        },
        isConnected: () => !!receive,
        disconnect() {
          receive = undefined;
        },
        sendInput(text) {
          // restty identifies itself as native Ghostty. Use direct Kitty placements
          // in the browser, including clients which select Unicode placeholders by brand.
          const reply = parsing && text === '\x1bP>|ghostty 1.0\x1b\\' ? '\x1bP>|Wish restty\x1b\\' : text;
          input(encoder.encode(reply));
          return true;
        },
        resize(c, r) {
          if (cols !== c || rows !== r) {
            cols = c;
            rows = r;
            resized();
          }
          return true;
        },
      },
    },
  });
  const runtime = term.getActivePane()!.runtime;
  const unsubscribeEvents = runtime.events.subscribe((event: { type: string; cols?: number; rows?: number }) => {
    if (
      event.type === 'term-size' &&
      typeof event.cols === 'number' &&
      typeof event.rows === 'number' &&
      (cols !== event.cols || rows !== event.rows)
    ) {
      cols = event.cols;
      rows = event.rows;
      resized();
    }
  });
  let backend = '';
  try {
    await runtime.lifecycle.init();
    backend = runtime.render.getBackend();
    if (backend === 'none') throw new Error('WebGPU / WebGL2 unavailable');
    runtime.io.connectPty();
    if (host.clientWidth > 0 && host.clientHeight > 0) runtime.interaction.updateSize(true);
  } catch (cause) {
    unsubscribeEvents();
    term.destroy();
    throw cause;
  }
  return {
    backend,
    get cols() {
      return cols;
    },
    get rows() {
      return rows;
    },
    fit: () => {
      if (host.clientWidth > 0 && host.clientHeight > 0) runtime.interaction.updateSize();
    },
    refresh: () => {
      if (host.clientWidth > 0 && host.clientHeight > 0) runtime.interaction.updateSize(true);
    },
    setPaused(paused: boolean) {
      runtime.terminal.setPaused(paused);
      if (!paused && host.clientWidth > 0 && host.clientHeight > 0) runtime.interaction.updateSize(true);
    },
    focus: () => runtime.interaction.focus(),
    reset() {
      decoder = new TextDecoder();
      receive?.('\x1bc');
    },
    async write(bytes) {
      parsing = true;
      try {
        receive?.(decoder.decode(bytes, { stream: true }));
      } finally {
        parsing = false;
      }
    },
    configure(next, t) {
      runtime.terminal.applyTheme(colors(t));
      if (next !== size) {
        size = next;
        runtime.terminal.setFontSize(next);
      }
    },
    dispose: () => {
      unsubscribeEvents();
      term.destroy();
    },
  };
}
