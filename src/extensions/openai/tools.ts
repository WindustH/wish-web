import { argumentsView, imageResult, webResult } from '../shared/presentation.ts';
import type { ExtensionToolPresentation } from '../types.ts';
export default [
  {
    ...{ name: 'openai_search', title: 'OpenAI Search', icon: 'web-search', tags: ['web', 'search'] },
    invocation: argumentsView,
    result: webResult,
  },
  {
    ...{ name: 'openai_fetch', title: 'OpenAI Fetch', icon: 'web-reader', tags: ['web', 'fetch', 'reader'] },
    invocation: argumentsView,
    result: webResult,
  },
  {
    ...{
      name: 'openai_image',
      title: 'OpenAI Image',
      icon: 'image',
      tags: ['image', 'generation', 'editing', 'reference'],
    },
    invocation: argumentsView,
    result: imageResult,
  },
  {
    ...{ name: 'chatgpt_image', title: 'ChatGPT Image', icon: 'image', tags: ['image', 'generation'] },
    invocation: argumentsView,
    result: imageResult,
  },
] satisfies ExtensionToolPresentation[];
