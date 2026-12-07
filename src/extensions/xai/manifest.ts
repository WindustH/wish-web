import { mediaFailed, mediaResult, record, transcriptResult } from '../shared/presentation.ts';
import additionalTools from './tools.ts';
import { defineAsyncComponent } from 'vue';
import type { ExtensionPresentation } from '../types.ts';
const VideoInvocation = defineAsyncComponent(() => import('../shared/components/VideoInvocation.vue'));
const Invocation = defineAsyncComponent(() => import('./TranscriptionInvocation.vue'));
const SpeechInvocation = defineAsyncComponent(() => import('./SpeechInvocation.vue'));
export default {
  id: 'xai',
  settings: ['image_generation', 'video_generation', 'audio_generation', 'audio_transcription'],
  tools: [
    ...additionalTools,
    {
      name: 'xai_video',
      title: 'xAI Video',
      icon: 'video',
      tags: ['video', 'generation', 'image-to-video', 'references', 'editing', 'extension'],
      invocation(context) {
        const request = record(context.arguments);
        return request && ['generate', 'edit', 'extend', 'status', 'list_jobs'].includes(String(request.action))
          ? { component: VideoInvocation, props: { request, session: context.session, provider: 'xai' } }
          : undefined;
      },
      failed: mediaFailed,
      result: (context) =>
        mediaResult(context, {
          kind: 'video',
          heading: 'xAI Video',
          emptyText: ['此会话还没有 xAI 视频任务。', 'This session has no xAI video jobs yet.'],
        }),
    },
    {
      name: 'xai_speech',
      title: 'xAI Speech',
      icon: 'audio',
      tags: ['audio', 'speech', 'tts', 'generation', 'timestamps'],
      invocation(context) {
        const request = record(context.arguments);
        return request && ['run', 'status', 'list_jobs'].includes(String(request.action))
          ? { component: SpeechInvocation, props: { request } }
          : undefined;
      },
      failed: mediaFailed,
      result: (context) =>
        mediaResult(context, {
          kind: 'speech',
          heading: 'xAI Speech',
          emptyText: ['此会话还没有 xAI 语音任务。', 'This session has no xAI speech jobs yet.'],
        }),
    },
    {
      name: 'xai_transcribe',
      title: 'xAI Transcribe',
      icon: 'mic',
      tags: ['audio', 'asr', 'transcription', 'speech-to-text'],
      invocation(context) {
        const request = record(context.arguments);
        return request && typeof request.audio === 'string' ? { component: Invocation, props: { request } } : undefined;
      },
      failed: mediaFailed,
      result: (context) => transcriptResult(context, 'xAI'),
    },
  ],
} satisfies ExtensionPresentation;
