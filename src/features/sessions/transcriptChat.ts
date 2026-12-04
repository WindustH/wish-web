import { inject, type InjectionKey } from 'vue';
import { chat, type ChatApi } from '../../core/state/chatSlice.ts';

// A preview has its own history window; its descendants must never act on the foreground conversation.
export const previewChatKey: InjectionKey<ChatApi> = Symbol('preview transcript');
export function useTranscriptChat() {
  const preview = inject(previewChatKey, null);
  return { chat: preview ?? chat, readOnly: preview !== null };
}
