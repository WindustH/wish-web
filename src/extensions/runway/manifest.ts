import { mediaFailed, mediaResult, record } from '../shared/presentation.ts';
import { defineAsyncComponent } from 'vue';
import type { ExtensionPresentation } from '../types.ts';
const VideoInvocation = defineAsyncComponent(() => import('../shared/components/VideoInvocation.vue'));
export default {
  id: 'runway',
  settings: ['video_generation'],
  tools: [
    {
      name: 'runway_video',
      title: 'Runway Video',
      icon: 'video',
      tags: ['video', 'generation', 'image-to-video', 'editing', 'keyframes', 'outpainting'],
      invocation(context) {
        const request = record(context.arguments);
        return request && ['generate', 'edit', 'status', 'list_jobs'].includes(String(request.action))
          ? { component: VideoInvocation, props: { request, session: context.session, provider: 'runway' } }
          : undefined;
      },
      failed: mediaFailed,
      result: (context) =>
        mediaResult(context, {
          kind: 'video',
          heading: 'Runway Video',
          emptyText: ['此会话还没有 Runway 视频任务。', 'This session has no Runway video jobs yet.'],
        }),
    },
  ],
} satisfies ExtensionPresentation;
