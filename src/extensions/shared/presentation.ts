import { imageArtifact, record } from './validation.ts';
// Presentation primitives; each extension chooses which to use in its own manifest.
import { defineAsyncComponent } from 'vue';
import type { ToolRenderContext } from './types.ts';
const Arguments = defineAsyncComponent(() => import('./components/Arguments.vue'));
const Images = defineAsyncComponent(() => import('./components/GeneratedImages.vue'));
const Web = defineAsyncComponent(() => import('./components/WebResult.vue'));
export function argumentsView(context: ToolRenderContext) {
  const request = record(context.arguments);
  return request ? { component: Arguments, props: { request } } : undefined;
}
export function imageResult(context: ToolRenderContext, heading?: string) {
  const output = record(context.output);
  if (!context.session || !Array.isArray(output?.images)) return undefined;
  const images = output.images.filter(imageArtifact);
  if (!images.length) return undefined;
  const props = { session: context.session, images };
  const model = typeof output.model === 'string' ? output.model : undefined;
  return { component: Images, props: heading ? { ...props, heading, model } : props };
}
export function webResult(context: ToolRenderContext) {
  const output = record(context.output) ?? record(context.metadata);
  return output ? { component: Web, props: { output } } : undefined;
}

export { record } from './validation.ts';
