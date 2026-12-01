import type { MarkdownIt } from 'markdown-it';
import { ICONS } from './icons.ts';

// Keep cached markup independent of wrap state. The mounted view owns pressed state.
function icon(name: 'wrap-text' | 'copy') {
  return `<svg class="icon sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICONS[name]}</svg>`;
}
const wrap = icon('wrap-text'),
  copy = icon('copy');
function codeKey(content: string) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < content.length; i++) hash = Math.imul(hash ^ content.charCodeAt(i), 0x01000193);
  return (hash >>> 0).toString(36);
}
export function markdownFence(markdown: MarkdownIt) {
  const fence = markdown.renderer.rules.fence!;
  markdown.renderer.rules.fence = (tokens, index, options, env, renderer) => {
    const escape = markdown.utils.escapeHtml;
    const copyLabel = escape(String(env?.copyLabel ?? 'Copy')),
      wrapLabel = escape(String(env?.wrapLabel ?? 'Wrap code lines'));
    const language = escape(tokens[index]!.info.trim().split(/\s+/)[0] ?? '');
    return `<div class="code-block" data-code-key="${codeKey(tokens[index]!.content)}"><div class="code-head"><span class="code-lang">${language}</span><button class="code-wrap btn ghost sm" type="button" data-code-wrap aria-label="${wrapLabel}" title="${wrapLabel}" aria-pressed="false">${wrap}</button><button class="code-copy btn ghost sm" type="button" aria-label="${copyLabel}" title="${copyLabel}">${copy}</button></div>${fence(tokens, index, options, env, renderer)}</div>`;
  };
}
