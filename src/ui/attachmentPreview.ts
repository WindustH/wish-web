import { shallowRef } from 'vue';
export type PreviewAttachment = {
  kind: string;
  name?: string;
  mime?: string;
  bytes?: ArrayBuffer;
  size?: number;
  localUrl?: string;
  url?: string;
  pastedText?: boolean;
  audioReference?: string;
  anchor?: HTMLElement;
  editText?: (text: string) => void | Promise<void>;
};
export const attachmentPreview = shallowRef<PreviewAttachment | null>(null);
export function previewAttachment(item: PreviewAttachment, event: Event | HTMLElement) {
  const anchor = event instanceof HTMLElement ? event : event.currentTarget;
  if (!(anchor instanceof HTMLElement)) return;
  if (attachmentPreview.value?.anchor === anchor) attachmentPreview.value = null;
  else attachmentPreview.value = { ...item, anchor };
}
