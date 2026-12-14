// Install with page.evaluate(installViewportProbe, { marker, roots, viewport, live, final, messageContext }).
// All selectors refer to the real chat DOM. marker is one unique, plain visible text token.
// This observer never writes layout/scroll/selection or retains a node across the handoff.
export function installViewportProbe({
  marker,
  roots,
  viewport,
  live,
  final,
  messageContext,
}) {
  const rows = [],
    marks = [];
  if (!marker || !roots || !viewport)
    throw Error("marker, roots and viewport required");
  const read = () => {
    const el = document.querySelector(viewport);
    if (!el) return { state: "no viewport" };
    const box = el.getBoundingClientRect(),
      vv = window.visualViewport;
    const candidates = [];
    for (const root of document.querySelectorAll(roots)) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode,
          i = node.data.indexOf(marker);
        if (i < 0) continue;
        const parent = node.parentElement;
        if (
          !parent ||
          (parent.checkVisibility
            ? !parent.checkVisibility({
                opacityProperty: true,
                visibilityProperty: true,
              })
            : getComputedStyle(parent).visibility === "hidden")
        )
          continue;
        const range = document.createRange();
        range.setStart(node, i);
        range.setEnd(node, i + marker.length);
        const r = range.getClientRects()[0];
        if (!r || r.width === 0 || r.height === 0) continue;
        const message = messageContext
          ? parent.closest(".entry-anchor[data-seq]")
          : null;
        const messageBox = message?.getBoundingClientRect();
        candidates.push({
          ...(message && messageBox
            ? {
                seq: Number(message.dataset.seq),
                messageY: messageBox.top,
                offsetInMessage: r.top - messageBox.top,
              }
            : {}),
          y: r.top,
          yVisual: r.top - (vv?.offsetTop || 0),
          yInChat: r.top - box.top,
          visible:
            r.bottom > Math.max(box.top, vv?.offsetTop || 0) &&
            r.top <
              Math.min(
                box.bottom,
                (vv?.offsetTop || 0) + (vv?.height || innerHeight),
              ),
        });
      }
    }
    return {
      top: el.scrollTop,
      gap: el.scrollHeight - el.clientHeight - el.scrollTop,
      viewportTop: box.top,
      vvHeight: vv?.height,
      vvTop: vv?.offsetTop,
      live: !!(live && el.querySelector(live)),
      final: !!(final && el.querySelector(final)),
      candidates,
    };
  };
  let raf;
  const sample = (t) => {
    rows.push({ t, ...read() });
    raf = requestAnimationFrame(sample);
  };
  raf = requestAnimationFrame(sample);
  window.__readingProbe = {
    mark(s) {
      marks.push({ s, t: performance.now() });
    },
    stop() {
      cancelAnimationFrame(raf);
      return { rows, marks };
    },
  };
}
