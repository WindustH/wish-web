import { mediaFailed, mediaResult, record } from '../shared/presentation.ts';
import additionalTools from './tools.ts';
import { defineAsyncComponent } from 'vue';
import type { ExtensionPresentation } from '../types.ts';
const Invocation = defineAsyncComponent(() => import('./SpeechInvocation.vue'));
export default {
  id: 'minimax',
  settings: ['video_generation', 'audio_generation', 'search'],
  tools: [
    ...additionalTools,
    {
      name: 'minimax_speech',
      title: 'MiniMax Speech',
      icon: 'audio',
      tags: ['audio', 'speech', 'tts', 'generation', 'subtitles', 'pronunciation', 'voice-effects', 'voice-mixing'],
      invocation(context) {
        const request = record(context.arguments);
        return request && ['run', 'status', 'list_jobs'].includes(String(request.action))
          ? { component: Invocation, props: { request } }
          : undefined;
      },
      failed: mediaFailed,
      result: (context) =>
        mediaResult(context, {
          kind: 'speech',
          heading: 'MiniMax Speech',
          emptyText: ['此会话还没有 MiniMax 语音任务。', 'This session has no MiniMax speech jobs yet.'],
        }),
    },
  ],
} satisfies ExtensionPresentation;
