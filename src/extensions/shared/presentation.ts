import { imageArtifact, record, mediaJob } from './validation.ts';
// Presentation primitives; each extension chooses which to use in its own manifest.
import { defineAsyncComponent } from 'vue';
import type { ToolRenderContext } from './types.ts';
import type { MediaJob } from '../../core/mediaGeneration.ts';
const Arguments = defineAsyncComponent(() => import('./components/Arguments.vue'));
const Images = defineAsyncComponent(() => import('./components/GeneratedImages.vue'));
const Jobs = defineAsyncComponent(() => import('./components/MediaJobs.vue'));
const Transcript = defineAsyncComponent(() => import('./components/Transcript.vue'));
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
export function mediaResult(
  context: ToolRenderContext,
  options?: { kind: MediaJob['kind']; heading: string; emptyText: readonly [zh: string, en: string] },
) {
  const output = record(context.output);
  if (!context.session || !output) return undefined;
  const isJob = (value: unknown) => mediaJob(value) && (!options || value.kind === options.kind);
  const jobs = isJob(output) ? [output] : Array.isArray(output.jobs) ? output.jobs.filter(isJob) : undefined;
  return jobs
    ? {
        component: Jobs,
        props: {
          session: context.session,
          jobs,
          collection: Array.isArray(output.jobs),
          ...(options ? { heading: options.heading, emptyText: options.emptyText } : {}),
        },
      }
    : undefined;
}
export function transcriptResult(context: ToolRenderContext, heading?: string) {
  const output = record(context.output);
  if (!context.session || typeof output?.text !== 'string') return undefined;
  const props = { session: context.session, output };
  return { component: Transcript, props: heading ? { ...props, heading } : props };
}
export function webResult(context: ToolRenderContext) {
  const output = record(context.output) ?? record(context.metadata);
  return output ? { component: Web, props: { output } } : undefined;
}

export { record } from './validation.ts';

export function mediaFailed(output: unknown): boolean {
  return mediaJob(output) && ['failed', 'outcome_unknown'].includes(output.status);
}
