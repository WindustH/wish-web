import { webFetchTool, webSearchTool } from '../shared/webTools.ts';
import type { ExtensionPresentation } from '../types.ts';

export default {
  id: 'zai_coding',
  settings: ['search', 'fetch'],
  tools: [
    webSearchTool('zai_coding_search', 'Z.AI Coding Plan Search (International)'),
    webFetchTool('zai_coding_fetch', 'Z.AI Coding Plan Fetch (International)'),
  ],
} satisfies ExtensionPresentation;
