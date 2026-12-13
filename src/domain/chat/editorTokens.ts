import { splitAttachmentText, type AttachmentTextPart } from '../../core/attachmentPlaceholders.ts';
import type { AttachmentInput } from '../../core/attachments.ts';

// A skill reference is self-contained, editable message text. No upload, remote
// lookup, or draft-side ID map is needed to restore a moved or pasted mention.
export function skillReference(name: string) {
  const quoted = JSON.stringify(name).replaceAll('<', '\\u003c').replaceAll('>', '\\u003e');
  return `@skill(${quoted})`;
}

type EditorPart =
  | AttachmentTextPart<AttachmentInput>
  | { type: 'skill'; name: string; start: number; text: string; attachment?: undefined };

export function editorParts(text: string, attachments: AttachmentInput[]): EditorPart[] {
  const parts = splitAttachmentText(text, attachments);
  if (!text.includes('@skill(')) return parts;
  const result: EditorPart[] = [];
  for (const part of parts) {
    if (part.type !== 'text') {
      result.push(part);
      continue;
    }
    let offset = 0;
    for (const match of part.text.matchAll(/@skill\(("(?:[^"\\\x00-\x1f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))+?")\)/g)) {
      const name: string = JSON.parse(match[1]!);
      if (new TextEncoder().encode(name).length > 256 || skillReference(name) !== match[0]) continue;
      if (match.index > offset)
        result.push({ type: 'text', text: part.text.slice(offset, match.index), start: part.start + offset });
      result.push({ type: 'skill', name, text: match[0], start: part.start + match.index });
      offset = match.index + match[0].length;
    }
    if (offset < part.text.length)
      result.push({ type: 'text', text: part.text.slice(offset), start: part.start + offset });
  }
  return result;
}
