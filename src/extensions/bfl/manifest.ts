import { imageResult, record } from '../shared/presentation.ts';
import { defineAsyncComponent } from 'vue';
import type { ExtensionPresentation, ToolRenderContext, ToolRenderBinding } from '../types.ts';
const Invocation = defineAsyncComponent(() => import('./ImageInvocation.vue'));
function invocation(context: ToolRenderContext): ToolRenderBinding | undefined {
  const request = record(context.arguments);
  if (
    !request ||
    typeof request.prompt !== 'string' ||
    (request.service !== undefined && typeof request.service !== 'string')
  )
    return undefined;
  return { component: Invocation, props: { session: context.session, request, fill: context.tool === 'bfl_fill' } };
}
function result(context: ToolRenderContext) {
  return imageResult(context, 'Black Forest Labs');
}
export default {
  id: 'bfl',
  settings: ['image_generation'],
  tools: [
    {
      name: 'bfl_generate',
      title: 'FLUX Image',
      icon: 'image',
      tags: ['image', 'generation', 'editing', 'reference'],
      invocation,
      result,
    },
    {
      name: 'bfl_fill',
      title: 'FLUX Fill',
      icon: 'image',
      tags: ['image', 'editing', 'inpainting', 'outpainting', 'mask'],
      invocation,
      result,
    },
  ],
} satisfies ExtensionPresentation;
