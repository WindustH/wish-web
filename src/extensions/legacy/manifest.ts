import { imageResult } from '../shared/presentation.ts';
import type { ExtensionPresentation } from '../types.ts';

// Compatibility presentation for existing unified-image-tool history.
export default {
  id: 'legacy-generators',
  tools: [
    {
      name: 'image_generate',
      title: 'Image Generate',
      icon: 'image',
      tags: ['image', 'generation'],
      result: imageResult,
    },
  ],
} satisfies ExtensionPresentation;
