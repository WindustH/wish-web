import tools from './tools.ts';
import type { ExtensionPresentation } from '../types.ts';
export default {
  id: 'minimax',
  settings: ['search'],
  tools,
} satisfies ExtensionPresentation;
