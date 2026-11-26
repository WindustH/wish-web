(() => {
  const MAX_ERRORS = 6;
  let runtimeErrors = [];
  let stopPicker = null;
  let updateTheme = null;
  const clip = (value, max) => {
    const s = String(value ?? '')
      .replace(/\s+/g, ' ')
      .trim();
    return s.length > max ? s.slice(0, max - 1) + '…' : s;
  };
  const clipRaw = (value, max) => {
    const s = String(value ?? '');
    return s.length > max ? s.slice(0, max - 1) + '…' : s;
  };
  const pushError = (msg) => {
    const text = clip(msg, 240);
    if (!text) return;
    runtimeErrors.push(text);
    if (runtimeErrors.length > MAX_ERRORS) runtimeErrors = runtimeErrors.slice(-MAX_ERRORS);
  };
  addEventListener('error', (e) => {
    const loc = e.filename ? ` (${e.filename.split('/').pop()}:${e.lineno || 0})` : '';
    pushError(`${e.message || 'Script error'}${loc}`);
  });
  addEventListener('unhandledrejection', (e) => {
    const r = e.reason;
    pushError(`Unhandled rejection: ${r && r.message ? r.message : String(r ?? 'unknown')}`);
  });
  addEventListener('pagehide', () => {
    if (stopPicker) stopPicker(false);
  });

  function isSensitive(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.tagName === 'INPUT' && (el.type || '').toLowerCase() === 'password') return true;
    const keys = [el.getAttribute?.('name'), el.id, el.getAttribute?.('autocomplete')]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return /(password|passwd|passcode|secret|token|api[-_]?key)/.test(keys);
  }
  function isVisible(el) {
    if (!el || el.nodeType !== 1 || el.hasAttribute('data-wish-picker')) return false;
    const style = getComputedStyle(el);
    if (!style || style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity) === 0)
      return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }
  function inViewport(rect, margin = 0) {
    return (
      rect.bottom >= -margin &&
      rect.top <= innerHeight + margin &&
      rect.right >= -margin &&
      rect.left <= innerWidth + margin
    );
  }
  function controlLabel(el) {
    const aria = el.getAttribute('aria-label');
    if (aria && aria.trim()) return clip(aria, 60);
    if (el.id) {
      try {
        const lbl = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
        if (lbl?.textContent?.trim()) return clip(lbl.textContent, 60);
      } catch {}
    }
    const parentLabel = el.closest?.('label');
    if (parentLabel?.textContent?.trim()) return clip(parentLabel.textContent, 60);
    return clip(el.getAttribute('placeholder') || el.getAttribute('name') || el.id || el.tagName.toLowerCase(), 60);
  }
  function controlValue(el) {
    if (isSensitive(el)) return '[redacted]';
    if (el.tagName === 'VIDEO' || el.tagName === 'AUDIO') {
      const cur = Number.isFinite(el.currentTime) ? el.currentTime.toFixed(1) : '0';
      const dur = Number.isFinite(el.duration) ? el.duration.toFixed(1) : '?';
      return `${el.paused ? 'paused' : 'playing'} ${cur}s/${dur}s`;
    }
    if (el.tagName === 'INPUT') {
      const type = (el.type || 'text').toLowerCase();
      if (type === 'checkbox' || type === 'radio') return el.checked ? 'checked' : 'unchecked';
      return clip(el.value ?? '', 160);
    }
    if (el.tagName === 'SELECT') {
      const opts = Array.from(el.selectedOptions || [])
        .map((o) => (o.textContent || o.value || '').trim())
        .filter(Boolean);
      return clip(opts.join(', ') || el.value || '', 160);
    }
    if (el.tagName === 'TEXTAREA') return clip(el.value ?? '', 160);
    return undefined;
  }
  function collectState() {
    const root = document.scrollingElement || document.documentElement || document.body;
    const vw = Math.round(innerWidth || 0);
    const vh = Math.round(innerHeight || 0);
    const sx = Math.round(scrollX || root?.scrollLeft || 0);
    const sy = Math.round(scrollY || root?.scrollTop || 0);
    const maxX = Math.max(0, Math.round((root?.scrollWidth || 0) - vw));
    const maxY = Math.max(0, Math.round((root?.scrollHeight || 0) - vh));
    const percent = maxY > 0 ? Math.min(100, Math.max(0, Math.round((sy / maxY) * 100))) : 0;
    const headings = [];
    for (const h of document.querySelectorAll('h1,h2,h3,h4')) {
      if (headings.length >= 8) break;
      if (!isVisible(h) || !inViewport(h.getBoundingClientRect(), Math.max(vh, 400))) continue;
      const t = clip(h.textContent, 120);
      if (t) headings.push(t);
    }
    const status = [];
    const pushStatus = (s) => {
      const t = clip(s, 140);
      if (t && status.length < 8 && !status.includes(t)) status.push(t);
    };
    if (document.body?.getAttribute('data-wish-status')) pushStatus(document.body.getAttribute('data-wish-status'));
    for (const el of document.querySelectorAll(
      '[data-wish-state],[role=status],[role=alert],[aria-live],progress,meter,[role=progressbar]',
    )) {
      if (status.length >= 8) break;
      if (el.closest?.('[data-wish-picker]')) continue;
      const attr = el.getAttribute('data-wish-state');
      if (attr) {
        pushStatus(attr);
        continue;
      }
      if (el.tagName === 'PROGRESS' || el.tagName === 'METER' || el.getAttribute('role') === 'progressbar') {
        const label = el.getAttribute('aria-label') || el.id || el.tagName.toLowerCase();
        const val = el.getAttribute('aria-valuenow') ?? el.value;
        const max = el.getAttribute('aria-valuemax') ?? el.max;
        pushStatus(max ? `${label}: ${val}/${max}` : `${label}: ${val}`);
        continue;
      }
      if (isVisible(el)) pushStatus(el.textContent);
    }
    const controls = [];
    for (const el of document.querySelectorAll('input,textarea,select,video,audio')) {
      if (controls.length >= 12) break;
      if (el.tagName === 'INPUT' && (el.type || '').toLowerCase() === 'hidden') continue;
      if (!isVisible(el)) continue;
      const item = { label: controlLabel(el), tag: el.tagName.toLowerCase(), value: controlValue(el) ?? '' };
      if (el.tagName === 'INPUT') item.type = (el.type || 'text').toLowerCase();
      controls.push(item);
    }
    let text = '';
    if (document.body) {
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      const parts = [];
      let total = 0;
      let node;
      while ((node = walker.nextNode()) && total < 1700) {
        const parentEl = node.parentElement;
        if (!parentEl || parentEl.closest('script,style,noscript,template,svg,[data-wish-picker]')) continue;
        const chunk = node.nodeValue.replace(/\s+/g, ' ').trim();
        if (!chunk || !isVisible(parentEl) || !inViewport(parentEl.getBoundingClientRect(), 0)) continue;
        parts.push(chunk);
        total += chunk.length + 1;
      }
      text = clip(parts.join(' '), 1600);
    }
    const state = {
      title: clip(document.title || '', 200),
      url: location.hash || '/',
      viewport: { width: vw, height: vh },
      scroll: { x: sx, y: sy, maxX, maxY, percent },
      headings,
      status,
      controls,
      text,
      errors: runtimeErrors.slice(-MAX_ERRORS),
    };
    const sel = clip(getSelection?.()?.toString() || '', 500);
    if (sel) state.selection = sel;
    return { state };
  }
  function cssSelector(el) {
    if (!el || el.nodeType !== 1) return '';
    if (el.id) {
      try {
        const sel = '#' + CSS.escape(el.id);
        if (document.querySelectorAll(sel).length === 1) return sel;
      } catch {}
    }
    const parts = [];
    let cur = el;
    while (cur && cur.nodeType === 1 && parts.length < 4) {
      let seg = cur.tagName.toLowerCase();
      if (cur.id) {
        try {
          parts.unshift('#' + CSS.escape(cur.id));
          break;
        } catch {}
      }
      for (const c of Array.from(cur.classList || [])
        .filter((c) => c && !c.startsWith('wish-'))
        .slice(0, 2)) {
        try {
          seg += '.' + CSS.escape(c);
        } catch {}
      }
      const parentEl = cur.parentElement;
      if (parentEl) {
        const sameTag = Array.from(parentEl.children).filter((s) => s.tagName === cur.tagName);
        if (sameTag.length > 1) seg += `:nth-of-type(${sameTag.indexOf(cur) + 1})`;
      }
      parts.unshift(seg);
      if (cur.tagName === 'BODY' || cur.tagName === 'HTML') break;
      cur = parentEl;
    }
    return parts.join(' > ');
  }
  function sanitizeHtml(el) {
    try {
      const clone = el.cloneNode(true);
      if (clone.nodeType !== 1) return '';
      for (const n of clone.querySelectorAll('script,[data-wish-picker]')) n.remove();
      for (const n of [clone, ...clone.querySelectorAll('*')]) {
        if (isSensitive(n)) n.setAttribute('value', '[redacted]');
        for (const attr of Array.from(n.attributes || [])) {
          if (/^data:/i.test(attr.value) && attr.value.length > 64) n.setAttribute(attr.name, '[data-uri]');
        }
      }
      return clipRaw(clone.outerHTML.replace(/\s+/g, ' '), 900);
    } catch {
      return '';
    }
  }
  function describeElement(el) {
    const rect = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    const sensitive = isSensitive(el);
    const attrs = {};
    const wanted = [
      'id',
      'class',
      'name',
      'type',
      'role',
      'href',
      'src',
      'alt',
      'title',
      'placeholder',
      'aria-label',
      'data-testid',
    ];
    for (const attr of Array.from(el.attributes || [])) {
      const k = attr.name.toLowerCase();
      if (!wanted.includes(k) && !k.startsWith('data-wish-')) continue;
      let v = attr.value;
      if (sensitive && k === 'value') v = '[redacted]';
      else if (/^data:/i.test(v) && v.length > 64) v = '[data-uri]';
      else v = clip(v, 160);
      attrs[k] = v;
    }
    const out = {
      selector: cssSelector(el),
      tag: el.tagName.toLowerCase(),
      attrs,
      rect: {
        x: Math.round(rect.left),
        y: Math.round(rect.top),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      },
      styles: {
        display: cs.display,
        position: cs.position,
        color: cs.color,
        backgroundColor: cs.backgroundColor,
        fontSize: cs.fontSize,
        overflow: cs.overflow,
        zIndex: cs.zIndex,
        opacity: cs.opacity,
      },
      text: sensitive ? '[redacted]' : clip(el.innerText ?? el.textContent ?? '', 400),
      html: sanitizeHtml(el),
    };
    const val = controlValue(el);
    if (val !== undefined) out.value = val;
    return out;
  }
  function pickerPalette(raw) {
    const t = raw && typeof raw === 'object' ? raw : {};
    return {
      accent: typeof t.accent === 'string' && t.accent ? t.accent : '#a64a33',
      fill: typeof t.fill === 'string' && t.fill ? t.fill : 'rgb(166 74 51 / 20%)',
      ring: typeof t.ring === 'string' && t.ring ? t.ring : 'rgb(255 255 255 / 60%)',
      tipBg: typeof t.tipBg === 'string' && t.tipBg ? t.tipBg : '#ffffff',
      tipFg: typeof t.tipFg === 'string' && t.tipFg ? t.tipFg : '#2e2d2a',
      tipBorder: typeof t.tipBorder === 'string' && t.tipBorder ? t.tipBorder : '#c1bcb4',
      tipShadow:
        typeof t.tipShadow === 'string' && t.tipShadow
          ? t.tipShadow
          : '0 4px 12px rgb(31 35 28 / 8%), 0 1px 2px rgb(31 35 28 / 6%)',
    };
  }
  function startPicker(initialTheme) {
    if (stopPicker) stopPicker(false);
    const box = document.createElement('div');
    box.setAttribute('data-wish-picker', '1');
    box.style.cssText =
      'position:fixed;pointer-events:none;z-index:2147483647;border-radius:4px;box-sizing:border-box;display:none;left:0;top:0;width:0;height:0;';
    const tip = document.createElement('div');
    tip.setAttribute('data-wish-picker', '1');
    tip.style.cssText =
      'position:fixed;pointer-events:none;z-index:2147483647;font:11px/1.35 ui-monospace,SFMono-Regular,Menlo,monospace;padding:3px 7px;border-radius:6px;white-space:nowrap;max-width:calc(100vw - 8px);overflow:hidden;text-overflow:ellipsis;display:none;left:0;top:0;';
    const applyTheme = (raw) => {
      const p = pickerPalette(raw);
      box.style.border = `2px solid ${p.accent}`;
      box.style.background = p.fill;
      box.style.boxShadow = `0 0 0 1px ${p.ring}`;
      tip.style.background = p.tipBg;
      tip.style.color = p.tipFg;
      tip.style.border = `1px solid ${p.tipBorder}`;
      tip.style.boxShadow = p.tipShadow;
    };
    applyTheme(initialTheme);
    updateTheme = applyTheme;
    const root = document.documentElement || document.body;
    root.append(box, tip);

    let current = null;
    let lastPointer = null;
    let touchOrigin = null;
    let syncFrame = 0;

    const hide = () => {
      box.style.display = 'none';
      tip.style.display = 'none';
    };
    const renderCurrent = () => {
      if (!current || !current.isConnected) {
        current = null;
        hide();
        return;
      }
      const r = current.getBoundingClientRect();
      const vw = innerWidth || 0;
      const vh = innerHeight || 0;
      let left = Math.max(0, r.left);
      let top = Math.max(0, r.top);
      let right = Math.min(vw, r.right);
      let bottom = Math.min(vh, r.bottom);
      for (let p = current.parentElement; p; p = p.parentElement) {
        const ov = getComputedStyle(p);
        if (ov && /hidden|auto|scroll|clip/.test(`${ov.overflowX} ${ov.overflowY}`)) {
          const pr = p.getBoundingClientRect();
          left = Math.max(left, pr.left);
          top = Math.max(top, pr.top);
          right = Math.min(right, pr.right);
          bottom = Math.min(bottom, pr.bottom);
        }
      }
      if (right - left <= 0 || bottom - top <= 0) {
        hide();
        return;
      }
      box.style.display = 'block';
      box.style.left = `${left}px`;
      box.style.top = `${top}px`;
      box.style.width = `${right - left}px`;
      box.style.height = `${bottom - top}px`;
      const id = current.id ? `#${current.id}` : '';
      const cls = Array.from(current.classList || [])
        .slice(0, 2)
        .map((c) => `.${c}`)
        .join('');
      tip.textContent = `${current.tagName.toLowerCase()}${id}${cls} ${Math.round(r.width)}×${Math.round(r.height)}`;
      tip.style.display = 'block';
      const tipW = tip.offsetWidth || 160;
      const tipH = tip.offsetHeight || 22;
      const tipTop = top >= tipH + 6 ? top - tipH - 4 : Math.min(vh - tipH - 4, bottom + 4);
      tip.style.left = `${Math.max(4, Math.min(left, vw - tipW - 4))}px`;
      tip.style.top = `${Math.max(4, tipTop)}px`;
    };
    const highlight = (el) => {
      if (!el || el.nodeType !== 1 || el.hasAttribute('data-wish-picker') || el.closest?.('[data-wish-picker]')) return;
      current = el;
      renderCurrent();
    };
    const targetAt = (x, y) => {
      const hit = document.elementFromPoint(x, y);
      return hit && !hit.closest?.('[data-wish-picker]') ? hit : null;
    };
    const scheduleSync = () => {
      if (syncFrame) return;
      syncFrame = requestAnimationFrame(() => {
        syncFrame = 0;
        if (lastPointer) {
          const hit = targetAt(lastPointer.x, lastPointer.y);
          if (hit) {
            highlight(hit);
            return;
          }
          current = null;
          hide();
          return;
        }
        renderCurrent();
      });
    };
    const onMove = (e) => {
      if (e.pointerType === 'touch') return;
      lastPointer = { x: e.clientX, y: e.clientY };
      highlight(targetAt(e.clientX, e.clientY) || e.target);
    };
    const onLeave = () => {
      lastPointer = null;
      current = null;
      hide();
    };
    const onTouchStart = (e) => {
      const t = e.touches?.[0];
      if (!t) return;
      lastPointer = null;
      touchOrigin = { x: t.clientX, y: t.clientY };
      highlight(targetAt(t.clientX, t.clientY));
    };
    const onTouchMove = (e) => {
      const t = e.touches?.[0];
      if (!t || !touchOrigin) return;
      if (Math.hypot(t.clientX - touchOrigin.x, t.clientY - touchOrigin.y) > 8) {
        touchOrigin = null;
        current = null;
        hide();
      }
    };
    const onClick = (e) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      e.stopPropagation();
      const el = targetAt(e.clientX, e.clientY) || current || e.target;
      cleanup();
      if (el && el.nodeType === 1) {
        const res = collectState();
        parent.postMessage({ type: 'wish-page-picked', state: res.state, element: describeElement(el) }, '*');
      } else {
        parent.postMessage({ type: 'wish-pick-cancel' }, '*');
      }
    };
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        stopPicker(true);
      }
    };
    const cleanup = () => {
      if (syncFrame) cancelAnimationFrame(syncFrame);
      syncFrame = 0;
      document.removeEventListener('pointermove', onMove, true);
      root.removeEventListener('pointerleave', onLeave);
      document.removeEventListener('touchstart', onTouchStart, true);
      document.removeEventListener('touchmove', onTouchMove, true);
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('scroll', scheduleSync, true);
      removeEventListener('resize', scheduleSync);
      removeEventListener('blur', onLeave);
      removeEventListener('keydown', onKey, true);
      box.remove();
      tip.remove();
      stopPicker = null;
      updateTheme = null;
    };
    stopPicker = (notify) => {
      cleanup();
      if (notify) parent.postMessage({ type: 'wish-pick-cancel' }, '*');
    };
    document.addEventListener('pointermove', onMove, true);
    root.addEventListener('pointerleave', onLeave);
    document.addEventListener('touchstart', onTouchStart, true);
    document.addEventListener('touchmove', onTouchMove, true);
    document.addEventListener('click', onClick, true);
    document.addEventListener('scroll', scheduleSync, { capture: true, passive: true });
    addEventListener('resize', scheduleSync, { passive: true });
    addEventListener('blur', onLeave);
    addEventListener('keydown', onKey, true);
  }
  addEventListener('message', (event) => {
    if (event.source !== parent) return;
    const type = event.data?.type;
    if (type === 'wish-page-state') {
      const port = event.ports[0];
      if (!port) return;
      try {
        port.postMessage(collectState());
      } catch (error) {
        port.postMessage({ error: String(error) });
      } finally {
        port.close();
      }
    } else if (type === 'wish-pick-start') {
      startPicker(event.data?.theme);
    } else if (type === 'wish-pick-theme') {
      if (updateTheme) updateTheme(event.data?.theme);
    } else if (type === 'wish-pick-stop') {
      if (stopPicker) stopPicker(false);
    }
  });
})();
