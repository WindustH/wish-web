import { imageResult, record } from '../shared/presentation.ts';
import { defineAsyncComponent } from 'vue';
import type { ExtensionPresentation } from '../types.ts';
const Invocation = defineAsyncComponent(() => import('./ImageInvocation.vue'));

export default {
  id: 'novelai',
  settings: ['image_generation'],
  tools: [
    {
      name: 'novelai_generate',
      title: 'NovelAI Image',
      icon: 'image',
      tags: ['image', 'generation', 'anime', 'editing', 'reference', 'character'],
      invocation(context) {
        const args = record(context.arguments);
        if (
          !args ||
          typeof args.prompt !== 'string' ||
          (args.service !== undefined && typeof args.service !== 'string')
        )
          return undefined;
        return { component: Invocation, props: { session: context.session, request: args } };
      },
      result: (context) => imageResult(context, 'NovelAI'),
    },
  ],
} satisfies ExtensionPresentation;
