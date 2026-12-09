import { tr } from '../../core/i18n/tr.ts';
export const categoryDefinitions = () =>
  [
    {
      id: 'image_generation',
      toolKey: 'image_generate',
      icon: 'image',
      label: tr('图片生成', 'Image generation'),
      summary: tr('生图服务、模型与账户', 'Image services, models and accounts'),
      description: tr(
        '生成或编辑图片，结果保存到会话。',
        'Generate or edit images and save the results to the session.',
      ),
    },
    {
      id: 'fetch',
      toolKey: 'web_fetch',
      icon: 'web-reader',
      label: tr('网页读取', 'Web fetch'),
      summary: tr('网页内容读取服务', 'Page reading services'),
      description: tr('读取网页内容，用于回答与资料整理。', 'Read webpages for answers and research.'),
    },
    {
      id: 'search',
      toolKey: 'web_search',
      icon: 'web-search',
      label: tr('联网搜索', 'Web search'),
      summary: tr('Web Search 用哪些搜索服务', 'The services Web Search asks'),
      description: tr('搜索互联网并获取相关来源。', 'Search the web and retrieve relevant sources.'),
    },
  ] as const;

export type ExtensionCategory = ReturnType<typeof categoryDefinitions>[number]['id'];
