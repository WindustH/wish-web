import { argumentsView, webResult } from './presentation.ts';
import type { ExtensionToolPresentation } from './types.ts';

export const webSearchTool = (name: string, title: string): ExtensionToolPresentation => ({
  name,
  title,
  icon: 'web-search',
  tags: ['web', 'search'],
  invocation: argumentsView,
  result: webResult,
});
export const webFetchTool = (name: string, title: string): ExtensionToolPresentation => ({
  name,
  title,
  icon: 'web-reader',
  tags: ['web', 'fetch', 'reader'],
  invocation: argumentsView,
  result: webResult,
});
