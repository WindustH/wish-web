<script setup lang="ts">
import { useMedia } from '../../ui/composables/useMedia.ts';
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { Terminal } from '@xterm/xterm';
import { prefs, type TerminalEngine } from '../../core/state/prefsSlice.ts';
import type { TerminalView } from './gpuTerminal.ts';
import type { TerminalSettings } from '../../core/configTypes.ts';
import { tr } from '../../core/i18n/tr.ts';
import { describeEmbeddedError, describeError } from '../../core/i18n/errorMessages.ts';
import { usePageActivity } from '../../ui/composables/usePageActivity.ts';
import { useSidebarResize } from '../../ui/composables/useSidebarResize.ts';
import { bus } from '../../core/bus.ts';
import { wishTerminalTheme } from '../../ui/terminalTheme.ts';
import {
  rememberTerminal,
  claimTerminal,
  parkTerminal,
  stashTerminalView,
  takeTerminalView,
  terminalFrontendOpen,
  type TerminalCallbacks,
} from './terminalLifetime.ts';
import {
  terminalState,
  startTerminal,
  terminalSocket,
  type TerminalState,
  type TerminalOutput,
} from '../../core/api/terminal.ts';
import '@xterm/xterm/css/xterm.css';
const coarsePointer = useMedia('(pointer: coarse)');
const props = defineProps<{ session: string; active: boolean; mobile: boolean }>();
const host = ref<HTMLElement>();
const state = ref<TerminalState | null>(null);
const settings = ref<TerminalSettings>({
  shell: '',
  persistence: 'none',
  per_session: false,
  session_name: '',
  font_size: 13,
  colors: {},
});
const fallback = ref('');
const error = ref(''),
  connected = ref(false);
const pageActive = usePageActivity();
const sidebarResizing = useSidebarResize();
let inFlightBytes = 0;
// The server accepts four pending PTY input frames, including short probe replies.
let inFlightFrames = 0;
let terminal: TerminalView | undefined,
  xterm: Terminal | undefined,
  slot: HTMLDivElement | undefined,
  callbacks: TerminalCallbacks | undefined,
  activeEngine: TerminalEngine = 'xterm',
  observer: ResizeObserver | undefined;
let themeObserver: MutationObserver | undefined,
  frame = 0,
  disposed = false,
  offset = 0,
  renderedId = '';
let ptyCols = 0,
  ptyRows = 0,
  needsRedraw = false;
let inputBlocked = false;
const lifetime = new AbortController();
let initialization: Promise<void> | undefined;
let fontMetricsDirty = false;
let renderIdle = Promise.resolve();
let appearance = '';
function applyAppearance() {
  if (!terminal) return;
  const theme = wishTerminalTheme(settings.value.colors);
  const key = JSON.stringify([settings.value.font_size, theme]);
  if (appearance === key) return;
  terminal.configure(settings.value.font_size, theme);
  appearance = key;
}
function bindCallbacks(target: TerminalCallbacks) {
  target.onInput = enqueue;
  target.onResize = () => scheduleFit();
  target.isPersistent = () => !!state.value?.persistent;
  target.isInputBlocked = () => inputBlocked;
}
async function initialize() {
  if (initialization) return initialization;
  initialization = (async () => {
    if (disposed || !host.value) return;
    const engine = prefs.terminalEngine.value;
    const cached = takeTerminalView(props.session, engine);
    if (cached) {
      slot = cached.slot;
      host.value.replaceChildren(slot);
      callbacks = cached.callbacks;
      bindCallbacks(callbacks);
      terminal = cached.view;
      xterm = cached.xterm;
      activeEngine = cached.engine;
      offset = cached.offset;
      renderedId = cached.terminalId;
      appearance = cached.appearance;
      ptyCols = cached.ptyCols;
      ptyRows = cached.ptyRows;
      if (cached.settings) settings.value = cached.settings;
      terminal.setPaused?.(false);
      terminal.refresh?.();
      if (xterm) xterm.refresh(0, xterm.rows - 1);
      applyAppearance();
    } else {
      slot = document.createElement('div');
      slot.className = 'terminal-canvas-slot';
      host.value.replaceChildren(slot);
      callbacks = {
        onInput: enqueue,
        onResize: () => scheduleFit(),
        isPersistent: () => !!state.value?.persistent,
        isInputBlocked: () => inputBlocked,
      };
      if (engine !== 'xterm') {
        try {
          const { gpuTerminal } = await import('./gpuTerminal.ts');
          if (disposed || !host.value || !slot) return;
          const bridge = callbacks;
          terminal = await gpuTerminal(
            engine,
            slot,
            settings.value.font_size,
            wishTerminalTheme(settings.value.colors),
            (bytes) => bridge.onInput(bytes),
            () => bridge.onResize(),
          );
          activeEngine = engine;
        } catch (cause) {
          if (disposed) return;
          fallback.value = tr('已改用 xterm.js', 'Using xterm.js') + ' · ' + describeError(cause).message;
        }
        if (disposed) {
          terminal?.dispose();
          slot?.remove();
          return;
        }
      }
      if (!terminal) {
        const [{ Terminal }, { FitAddon }, { ImageAddon }, { Unicode11Addon }] = await Promise.all([
          import('@xterm/xterm'),
          import('@xterm/addon-fit'),
          import('@xterm/addon-image'),
          import('@xterm/addon-unicode11'),
        ]);
        if (disposed || !host.value || !slot) return;
        const bridge = callbacks;
        const term = (xterm = new Terminal({
          cursorBlink: true,
          fontSize: settings.value.font_size,
          fontFamily: getComputedStyle(document.documentElement).getPropertyValue('--mono'),
          fontWeightBold: '600',
          scrollback: 5000,
          theme: wishTerminalTheme(settings.value.colors),
          allowProposedApi: true,
        }));
        const fit = new FitAddon();
        term.loadAddon(fit);
        term.loadAddon(new Unicode11Addon());
        term.unicode.activeVersion = '11';
        term.open(slot);
        term.loadAddon(
          new ImageAddon({
            kittySupport: true,
            kittySizeLimit: 32 * 1024 * 1024,
            sixelSupport: true,
            iipSupport: true,
            storageLimit: 32,
            pixelLimit: 8 * 1024 * 1024,
            sixelSizeLimit: 32 * 1024 * 1024,
            iipSizeLimit: 32 * 1024 * 1024,
          }),
        );
        // Multi-protocol clients probe Kitty before requesting primary device attributes.
        // Prefer direct Kitty placement for that negotiation only. Sixel-only clients
        // and multiplexers still receive the addon's normal capability report.
        let kittyReplyAt = -Infinity;
        term.parser.registerCsiHandler({ final: 'c' }, ([parameter]) => {
          const negotiatedKitty = performance.now() - kittyReplyAt < 500;
          kittyReplyAt = -Infinity;
          if (parameter || !negotiatedKitty || bridge.isPersistent()) return false;
          term.input('\x1b[?62;9;22c', false);
          return true;
        });
        term.onData((text) => {
          if (!bridge.isInputBlocked() && text.startsWith('\x1b_Gi=') && text.endsWith(';OK\x1b\\'))
            kittyReplyAt = performance.now();
          bridge.onInput(new TextEncoder().encode(text));
        });
        term.onBinary((text) => bridge.onInput(Uint8Array.from(text, (character) => character.charCodeAt(0))));
        activeEngine = 'xterm';
        terminal = {
          get cols() {
            return term.cols;
          },
          get rows() {
            return term.rows;
          },
          focus: () => term.focus(),
          fit: () => fit.fit(),
          refresh: () => term.refresh(0, term.rows - 1),
          reset: () => term.reset(),
          write: (bytes) => new Promise((resolve) => term.write(bytes, resolve)),
          configure(size, theme) {
            term.options.fontSize = size;
            term.options.theme = theme;
          },
          dispose: () => term.dispose(),
        };
      }
    }
    if (document.activeElement === host.value.closest('[data-terminal-input]')) terminal.focus();
    host.value.dataset.engine = activeEngine;
    if (terminal.backend) host.value.dataset.backend = terminal.backend;
    else delete host.value.dataset.backend;
    observer = new ResizeObserver(() => scheduleFit());
    observer.observe(host.value);
    themeObserver = new MutationObserver(applyAppearance);
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['style', 'class', 'data-theme'],
    });
    document.fonts.addEventListener('loadingdone', refreshFontMetrics);
    void document.fonts.ready.then(() => refreshFontMetrics());
    scheduleFit();
  })().catch((cause) => {
    initialization = undefined;
    throw cause;
  });
  return initialization;
}
function refreshFontMetrics(event?: Event) {
  if (disposed || !xterm) return;
  const fonts = (event as FontFaceSetLoadEvent | undefined)?.fontfaces;
  if (
    fonts?.length &&
    !fonts.some((font) =>
      xterm!.options.fontFamily!.toLowerCase().includes(font.family.replace(/["']/g, '').toLowerCase()),
    )
  )
    return;
  fontMetricsDirty = true;
  scheduleFit();
}
function applyFontMetrics() {
  if (!fontMetricsDirty || !xterm) return;
  fontMetricsDirty = false;
  // Maple's CJK subsets load on demand. xterm 6's DOM renderer retains fallback
  // glyph widths even after refresh()/fit(). Reapply the equivalent font stack
  // through its public options API to invalidate that cache, including when the
  // Latin cell width is unchanged. Whitespace changes no font selection.
  const family = xterm.options.fontFamily!.trim();
  xterm.options.fontFamily = xterm.options.fontFamily === family ? `${family} ` : family;
  xterm.refresh(0, xterm.rows - 1);
}
let writing = false;
let fitPending = false;
let resizeTimer: ReturnType<typeof setTimeout> | undefined;
let bounceTimer: ReturnType<typeof setTimeout> | undefined;
async function writeOutput(bytes: Uint8Array) {
  writing = true;
  try {
    await terminal!.write(bytes);
  } finally {
    writing = false;
    if (fitPending) fitTerminal(true);
  }
}
function sendResize(cols: number, rows: number) {
  if (!socket || socket.readyState !== WebSocket.OPEN || !state.value?.running) return;
  clearTimeout(bounceTimer);
  bounceTimer = undefined;
  socket.send(JSON.stringify({ type: 'resize', cols, rows }));
  ptyCols = cols;
  ptyRows = rows;
  state.value.cols = cols;
  state.value.rows = rows;
  needsRedraw = false;
}
function nudgeRedraw(cols: number, rows: number) {
  if (!socket || socket.readyState !== WebSocket.OPEN || !state.value?.running) return;
  const activeSocket = socket;
  const own = generation;
  const altCols = cols > 2 ? cols - 1 : cols + 1;
  needsRedraw = false;
  clearTimeout(bounceTimer);
  activeSocket.send(JSON.stringify({ type: 'resize', cols: altCols, rows }));
  ptyCols = altCols;
  ptyRows = rows;
  bounceTimer = setTimeout(() => {
    bounceTimer = undefined;
    if (own !== generation || socket !== activeSocket || activeSocket.readyState !== WebSocket.OPEN) return;
    if (!state.value?.running) return;
    const finalCols = terminal ? Math.min(500, Math.max(2, terminal.cols)) : cols;
    const finalRows = terminal ? Math.min(300, Math.max(2, terminal.rows)) : rows;
    activeSocket.send(JSON.stringify({ type: 'resize', cols: finalCols, rows: finalRows }));
    ptyCols = finalCols;
    ptyRows = finalRows;
    state.value.cols = finalCols;
    state.value.rows = finalRows;
  }, 50);
}
function fitTerminal(immediate = false) {
  // resize() flushes xterm synchronously, which would interrupt an async image placement.
  fitPending = writing;
  if (writing || disposed) return;
  if (!props.active || !pageActive.value || !terminal || !host.value?.clientHeight || !host.value.clientWidth) return;
  applyFontMetrics();
  terminal.fit();
  if (!state.value?.running) return;
  const cols = Math.min(500, Math.max(2, terminal.cols)),
    rows = Math.min(300, Math.max(2, terminal.rows));
  // Wait for historical replay to finish so old-dimension bytes never interleave with a fresh redraw.
  if (inputBlocked) {
    fitPending = true;
    return;
  }
  if (socket?.readyState !== WebSocket.OPEN) return;
  const sameSize = cols === state.value.cols && rows === state.value.rows && cols === ptyCols && rows === ptyRows;
  if (sameSize) {
    if (needsRedraw) nudgeRedraw(cols, rows);
    return;
  }
  if (!immediate && sidebarResizing?.value) {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      resizeTimer = undefined;
      fitTerminal(true);
    }, 60);
    return;
  }
  clearTimeout(resizeTimer);
  resizeTimer = undefined;
  sendResize(cols, rows);
}
function scheduleFit(immediate = false) {
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(() => void fitTerminal(immediate));
}

let socket: WebSocket | undefined, connection: AbortController | undefined;
let heartbeat: ReturnType<typeof setInterval> | undefined, retryTimer: ReturnType<typeof setTimeout> | undefined;
let inputTimer: ReturnType<typeof setTimeout> | undefined;
const queue: Uint8Array<ArrayBuffer>[] = [];
let queuedBytes = 0,
  generation = 0,
  reconnects = 0;
let starting: Promise<void> | undefined;
let reconnectPending = false;
let receivedOffset = 0;
const exits: number[] = [];
function clearInput() {
  queue.length = 0;
  queuedBytes = 0;
  inFlightBytes = 0;
  inFlightFrames = 0;
  clearTimeout(inputTimer);
}
function enqueue(bytes: Uint8Array) {
  if (!connected.value || !state.value?.running || inputBlocked || disposed) return;
  if (queuedBytes + inFlightBytes + bytes.length > 1024 * 1024) {
    error.value = tr('粘贴内容过大，请分段输入。', 'Paste is too large. Send smaller sections.');
    return;
  }
  error.value = '';
  for (let index = 0; index < bytes.length; index += 8192) queue.push(bytes.slice(index, index + 8192));
  queuedBytes += bytes.length;
  flushInput();
}
function flushInput() {
  if (!socket || socket.readyState !== WebSocket.OPEN) {
    clearInput();
    return;
  }
  while (queue.length && socket.bufferedAmount < 65536 && inFlightFrames < 4) {
    const bytes = queue.shift()!;
    queuedBytes -= bytes.length;
    inFlightBytes += bytes.length;
    inFlightFrames++;
    socket.send(bytes);
  }
  if (queue.length && inFlightFrames < 4) inputTimer = setTimeout(flushInput, 8);
}
function special(text: string) {
  enqueue(new TextEncoder().encode(text));
  terminal?.focus();
}
function disconnect(park = false) {
  generation++;
  connection?.abort();
  connection = undefined;
  clearTimeout(retryTimer);
  clearTimeout(resizeTimer);
  clearTimeout(bounceTimer);
  resizeTimer = undefined;
  bounceTimer = undefined;
  clearInterval(heartbeat);
  clearInput();
  const old = socket;
  socket = undefined;
  if (park) terminal?.setPaused?.(true);
  if (park && state.value?.running) parkTerminal(props.session, state.value, old, Math.max(offset, receivedOffset));
  else old?.close();
  connected.value = false;
}
function applySettings(value?: TerminalSettings) {
  if (!value) return;
  settings.value = value;
  if (terminal) {
    applyAppearance();
    scheduleFit();
  }
}
async function connect() {
  if (!props.active || !pageActive.value || disposed || !terminalFrontendOpen()) return;
  disconnect();
  const own = generation;
  const controller = new AbortController();
  connection = controller;
  try {
    await nextTick();
    const [, current] = await Promise.all([initialize(), terminalState(props.session, controller.signal)]);
    // A write already handed to the emulator can finish after the view parks. Wait for
    // its cursor update before asking the server to replay from that cursor.
    await renderIdle;
    if (controller.signal.aborted || !terminal) return;
    terminal.setPaused?.(false);
    applySettings(current.settings);
    state.value = current.terminal;
    if (controller.signal.aborted) return;
    if (!state.value?.running) {
      terminal.fit();
      // Observe a completed start even after navigation so document ownership can retain or release it.
      const created = await startTerminal(
        props.session,
        Math.min(500, Math.max(2, terminal.cols || 80)),
        Math.min(300, Math.max(2, terminal.rows || 24)),
      );
      state.value = created.terminal;
      rememberTerminal(props.session, created.terminal);
      applySettings(created.settings);
      if (controller.signal.aborted || disposed) {
        parkTerminal(props.session, created.terminal, undefined, 0);
        return;
      }
    }
    ptyCols = state.value.cols;
    ptyRows = state.value.rows;
    rememberTerminal(props.session, state.value);
    if (renderedId !== state.value.id) {
      await terminal.reset();
      if (controller.signal.aborted) return;
      offset = 0;
      renderedId = state.value.id;
      needsRedraw = false;
      clearInput();
    }
    const { socket: ws, replayUntil } = await terminalSocket(props.session, state.value.id, offset, controller.signal);
    if (controller.signal.aborted) {
      ws.close();
      return;
    }
    socket = ws;
    receivedOffset = offset;
    let rendered = Promise.resolve();
    let eof = false;
    const failed = (cause: unknown) => {
      if (own === generation) {
        error.value = describeError(cause).message;
        ws.close();
      }
    };
    let lastPong = performance.now();
    ws.onopen = () => {
      if (own !== generation) {
        ws.close();
        return;
      }
      claimTerminal(props.session, state.value!.id, ws);
      connected.value = true;
      inputBlocked = offset < replayUntil;
      if (xterm) xterm.options.disableStdin = inputBlocked;
      reconnects = 0;
      error.value = '';
      terminal?.refresh?.();
      scheduleFit(true);
      const ping = () => {
        if (performance.now() - lastPong > 45000) {
          ws.close();
          return;
        }
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'ping', time: performance.now() }));
      };
      ping();
      heartbeat = setInterval(ping, 15000);
    };
    ws.onmessage = (event) => {
      let message: {
        type: string;
        output: TerminalOutput;
        bytes: number;
        message: string;
        error_code?: unknown;
        error_details?: unknown;
      };
      try {
        message = JSON.parse(event.data);
        if (message.type === 'pong') {
          lastPong = performance.now();
          return;
        }
        if (message.type === 'input_ack') {
          if (own === generation) {
            inFlightFrames = Math.max(0, inFlightFrames - 1);
            inFlightBytes = Math.max(0, inFlightBytes - message.bytes);
            flushInput();
          }
          return;
        }
        if (message.type === 'output') receivedOffset = message.output.next_offset;
      } catch (cause) {
        failed(cause);
        return;
      }
      rendered = rendered
        .then(async () => {
          if (own !== generation || !terminal) return;
          if (message.type === 'error') {
            error.value = describeEmbeddedError(
              message.error_code,
              message.message,
              message.error_details,
              tr('终端连接失败。', 'The terminal connection failed.'),
            );
            ws.close();
            return;
          }
          if (message.type !== 'output') return;
          const output: TerminalOutput = message.output;
          state.value = output.terminal;
          if (state.value.error_code)
            error.value = describeEmbeddedError(
              state.value.error_code,
              state.value.error,
              state.value.error_details,
              tr('终端进程失败。', 'The terminal process failed.'),
            );
          if (state.value.running || (output.eof && !output.data)) rememberTerminal(props.session, state.value);
          if (output.reset) {
            await terminal.reset();
            // Truncated history cannot reconstruct full-screen TUIs like nvim;
            // ask the foreground program for a SIGWINCH redraw once replay finishes.
            needsRedraw = true;
          }
          if (output.data) {
            const bytes = Uint8Array.from(atob(output.data), (c) => c.charCodeAt(0));
            // Parser-generated replies from old DA/DSR/OSC queries must never
            // reach today's foreground program. Split exactly at the server's
            // attachment cursor, even when a frame spans replay and live output.
            const replayBytes = Math.max(0, Math.min(bytes.length, replayUntil - (output.next_offset - bytes.length)));
            if (replayBytes) {
              inputBlocked = true;
              if (xterm) xterm.options.disableStdin = true;
              await writeOutput(bytes.subarray(0, replayBytes));
              offset = Math.max(offset, output.next_offset - bytes.length + replayBytes);
            }
            if (own !== generation) return;
            if (replayBytes < bytes.length) {
              inputBlocked = false;
              if (xterm) xterm.options.disableStdin = false;
              await writeOutput(bytes.subarray(replayBytes));
              offset = Math.max(offset, output.next_offset);
            }
          }
          if (own !== generation) return;
          offset = output.next_offset;
          if (offset >= replayUntil && inputBlocked) {
            inputBlocked = false;
            if (xterm) xterm.options.disableStdin = false;
            fitPending = true;
          }
          if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'ack', offset }));
          if (
            !inputBlocked &&
            state.value.running &&
            (fitPending ||
              needsRedraw ||
              (!resizeTimer &&
                !bounceTimer &&
                (state.value.cols !== ptyCols || state.value.rows !== ptyRows) &&
                (state.value.cols !== terminal.cols || state.value.rows !== terminal.rows)))
          ) {
            fitTerminal(true);
          }
          eof = !output.terminal.running && output.eof;
        })
        .catch(failed);
      renderIdle = rendered;
    };
    ws.onerror = () => {
      if (own === generation)
        error.value = tr(
          '终端连接中断，正在重连。输入不会重发。',
          'Terminal disconnected. Reconnecting; input will not be resent.',
        );
    };
    ws.onclose = () => {
      void rendered.finally(() => {
        if (own !== generation || disposed) return;
        connected.value = false;
        clearInterval(heartbeat);
        clearTimeout(resizeTimer);
        clearTimeout(bounceTimer);
        resizeTimer = undefined;
        bounceTimer = undefined;
        clearInput();
        if (!props.active || !terminalFrontendOpen()) return;
        if (eof && state.value?.persistent) {
          error.value = tr(
            '已与持久化终端断开。可重新连接；若连接失败，请检查已有会话设置。',
            'Detached from the persistent terminal. Reconnect when ready; if attachment failed, check the existing session settings.',
          );
          return;
        }
        if (eof) {
          exits.push(Date.now());
          while (exits.length && Date.now() - exits[0]! > 10000) exits.shift();
          if (exits.length >= 3) {
            error.value = tr(
              'Shell 连续退出，请检查终端配置后重试。',
              'Shell exited repeatedly. Check terminal settings and retry.',
            );
            return;
          }
        }
        retryTimer = setTimeout(reconnect, eof ? 150 : Math.min(5000, 300 * 2 ** reconnects++));
      });
    };
  } catch (cause) {
    if (!controller.signal.aborted && !disposed) error.value = describeError(cause).message;
  }
}
function reconnect() {
  if (starting) {
    reconnectPending = true;
    return;
  }
  reconnectPending = false;
  error.value = '';
  starting = connect().finally(() => {
    starting = undefined;
    if (reconnectPending) {
      reconnectPending = false;
      if (!disposed && props.active && pageActive.value && terminalFrontendOpen()) reconnect();
    }
  });
}
const offConfig = bus.on('configuration.changed', () => {
  void terminalState(props.session, lifetime.signal)
    .then((value) => applySettings(value.settings))
    .catch(() => {});
});
function restored(event: PageTransitionEvent) {
  if (event.persisted && props.active) reconnect();
}
onMounted(() => {
  window.addEventListener('pageshow', restored);
  if (sidebarResizing) {
    watch(sidebarResizing, (dragging) => {
      if (!dragging && props.active && pageActive.value) scheduleFit(true);
    });
  }
  watch(pageActive, (visible) => {
    if (visible && props.active && !connected.value) reconnect();
    else if (!visible) disconnect(true);
  });
  watch(
    () => props.active,
    (active) => {
      if (active) reconnect();
      else disconnect(true);
    },
    { immediate: true },
  );
});
onBeforeUnmount(() => {
  disposed = true;
  offConfig();
  disconnect(true);
  lifetime.abort();
  window.removeEventListener('pageshow', restored);
  document.fonts.removeEventListener('loadingdone', refreshFontMetrics);
  cancelAnimationFrame(frame);
  observer?.disconnect();
  themeObserver?.disconnect();
  if (
    terminal &&
    slot &&
    callbacks &&
    state.value?.running &&
    renderedId === state.value.id &&
    terminalFrontendOpen()
  ) {
    stashTerminalView({
      session: props.session,
      terminalId: renderedId,
      engine: activeEngine,
      slot,
      view: terminal,
      xterm,
      callbacks,
      offset,
      appearance,
      settings: settings.value,
      ptyCols,
      ptyRows,
    });
  } else {
    terminal?.dispose();
    slot?.remove();
  }
});
</script>
<template>
  <section
    class="session-terminal"
    data-keyboard-boundary
    data-terminal-input
    tabindex="-1"
    @workspace-focus="terminal?.focus()"
    :aria-label="tr('交互终端', 'Interactive terminal')"
  >
    <div v-if="fallback" role="status" class="terminal-message">{{ fallback }}</div>
    <div v-if="error" class="terminal-message" role="alert">
      {{ error }} <button class="btn ghost sm" @click="reconnect">{{ tr('重试', 'Retry') }}</button>
    </div>
    <div class="terminal-stage" data-sheet-drag-ignore data-gesture-ignore>
      <div ref="host" class="terminal-host" />
    </div>
    <div
      v-if="(mobile || coarsePointer) && state?.running"
      class="terminal-keys"
      :aria-label="tr('终端按键', 'Terminal keys')"
    >
      <button
        v-for="key in [
          { label: 'Esc', data: '\x1b' },
          { label: 'Tab', data: '\t' },
          { label: 'Ctrl+C', data: '\x03' },
          { label: 'Ctrl+D', data: '\x04' },
          { label: '↑', data: '\x1b[A' },
          { label: '↓', data: '\x1b[B' },
          { label: '←', data: '\x1b[D' },
          { label: '→', data: '\x1b[C' },
        ]"
        :key="key.label"
        class="btn ghost sm"
        @pointerdown.prevent
        @click="special(key.data)"
      >
        {{ key.label }}
      </button>
    </div>
  </section>
</template>
<style scoped>
.session-terminal {
  /* Prose spacing and mobile text autosizing must not distort xterm's measured cells. */
  -webkit-text-size-adjust: none;
  text-size-adjust: none;
  text-rendering: auto;
  font-synthesis: none;
  text-autospace: no-autospace;
  letter-spacing: 0;
  font-variant-ligatures: none;
  font-kerning: none;
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}
.terminal-stage {
  flex: 1;
  min-height: 0;
  position: relative;
}
.terminal-host {
  position: absolute;
  inset: 2px 6px 0;
  overflow: hidden;
}
.terminal-host :deep(.terminal-canvas-slot) {
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
}
.terminal-message {
  margin: 0;
  padding: 6px 10px;
  font-size: 12px;
  color: var(--fg-muted);
  overflow-wrap: anywhere;
}
.terminal-keys {
  display: flex;
  justify-content: space-between;
  padding: 4px 4px max(4px, env(safe-area-inset-bottom));
  border-top: 1px solid var(--line);
}
.terminal-keys .btn {
  padding: 0 5px;
  min-height: 32px;
  font-size: 11px;
}
.terminal-host :deep(.xterm-viewport) {
  background-color: transparent;
}
.terminal-host :deep(.composition-view) {
  background: var(--bg);
  color: var(--fg);
}
.terminal-host :deep(.xterm) {
  height: 100%;
}
</style>
