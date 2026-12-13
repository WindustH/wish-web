import { splitAttachmentText, type AttachmentTextPart } from '../../core/attachmentPlaceholders.ts';
import type { AttachmentInput } from '../../core/attachments.ts';

import { skillMentions } from '../../core/skillMentions.ts';

type EditorPart =
  | AttachmentTextPart<AttachmentInput>
  | { type: 'skill'; path: string; name: string; start: number; text: string; attachment?: undefined };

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
    for (const token of skillMentions(part.text)) {
      if (token.start > offset)
        result.push({ type: 'text', text: part.text.slice(offset, token.start), start: part.start + offset });
      result.push({ ...token, type: 'skill', start: part.start + token.start });
      offset = token.start + token.text.length;
    }
    if (offset < part.text.length)
      result.push({ type: 'text', text: part.text.slice(offset), start: part.start + offset });
  }
  return result;
}
