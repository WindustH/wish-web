import { webFetchTool, webSearchTool } from '../shared/webTools.ts';
import type { ExtensionPresentation } from '../types.ts';

export default {
  id: 'zhipu_coding',
  settings: ['search', 'fetch'],
  tools: [
    webSearchTool('zhipu_coding_search', 'Zhipu Coding Plan Search (China)'),
    webFetchTool('zhipu_coding_fetch', 'Zhipu Coding Plan Fetch (China)'),
  ],
} satisfies ExtensionPresentation;
