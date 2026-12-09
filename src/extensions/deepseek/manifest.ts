import tools from './tools.ts';
import type { ExtensionPresentation } from '../types.ts';
export default {
  id: 'deepseek',
  settings: ['search', 'fetch'],
  tools,
} satisfies ExtensionPresentation;
