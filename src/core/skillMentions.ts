import type { SkillEntry } from './api/types.ts';

// Names can differ from folder names. Freeze the selected file in the draft;
// neither a retry nor a later change in discovery order should retarget it.
export type SkillMention = Pick<SkillEntry, 'name' | 'dir'>;
export function skillReference({ name, dir }: SkillMention) {
  const separator = /^[A-Za-z]:\\|^\\\\/.test(dir) ? '\\' : '/';
  const file = (dir.endsWith(separator) ? dir : dir + separator) + 'SKILL.md';
  const quoted = JSON.stringify([name, file]).replaceAll('<', '\\u003c').replaceAll('>', '\\u003e');
  return `@skill(${quoted})`;
}

// This form lives only in the editor. It carries no file bytes or access grant.
export function* skillMentions(text: string) {
  for (const match of text.matchAll(/@skill\((\["(?:[^"\\]|\\.)*","(?:[^"\\]|\\.)*"\])\)/g)) {
    try {
      const [name, path] = JSON.parse(match[1]!) as [string, string];
      if (name && /[/\\]SKILL\.md$/.test(path)) yield { text: match[0], start: match.index, name, path };
    } catch {
      /* malformed pasted notation remains ordinary text */
    }
  }
}

export function expandSkillPaths(text: string) {
  let value = '',
    offset = 0;
  for (const token of skillMentions(text)) {
    value += text.slice(offset, token.start);
    if (value && !/\s$/.test(value)) value += ' ';
    value += token.path;
    offset = token.start + token.text.length;
    if (offset < text.length && !/\s/.test(text[offset]!)) value += ' ';
  }
  return value + text.slice(offset);
}
