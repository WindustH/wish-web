import tools from './tools.ts';
import type { ExtensionPresentation } from '../types.ts';
export default {
  id: 'xai',
  settings: ['image_generation'],
  tools,
} satisfies ExtensionPresentation;
