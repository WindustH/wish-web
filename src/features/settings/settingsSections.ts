import { computed } from 'vue';
import { tr } from '../../core/i18n/tr.ts';
export const sectionGroups = computed(() => [
  { id: 'conversation', label: tr('对话与模型', 'Conversations and models') },
  { id: 'capabilities', label: tr('能力与扩展', 'Tools and extensions') },
  { id: 'environment', label: tr('环境与本机', 'Environment and device') },
]);

export const sections = computed(() => [
  {
    id: 'service',
    group: 'conversation',
    icon: 'service',
    label: tr('会话', 'Sessions'),
    summary: tr('默认模型、提示词与上下文', 'Model, instructions and context'),
    description: tr(
      '新会话的默认模型、工作目录、提示词和上下文压缩。',
      'Defaults for new sessions: model, working directory, instructions and context compaction.',
    ),
  },
  {
    id: 'accounts',
    group: 'conversation',
    icon: 'key',
    label: tr('账户', 'Accounts'),
    summary: tr('凭据与订阅登录', 'Credentials and sign-in'),
    description: tr(
      '模型、搜索、网页读取、媒体生成与语音转写服务使用的账户。',
      'Accounts for models, search, web fetch, media generation and transcription.',
    ),
  },
  {
    id: 'providers',
    group: 'conversation',
    icon: 'model',
    label: tr('模型', 'Models'),
    summary: tr('连接、认证与模型管理', 'Connections, credentials and models'),
    description: tr(
      '配置模型服务与关联账户，保存后对新的调用生效。',
      'Model providers and linked accounts. Saved changes apply to new calls.',
    ),
  },
  {
    id: 'tools',
    group: 'capabilities',
    icon: 'tool',
    label: tr('工具', 'Tools'),
    summary: tr('内置工具与 Shell', 'Built-in tools and the shell'),
    description: tr(
      '新会话默认启用的内置工具，以及 Shell 执行命令的环境。',
      'Built-in tools new sessions start with, and where the shell runs commands.',
    ),
  },
  {
    id: 'extensions',
    group: 'capabilities',
    icon: 'extensions',
    label: tr('扩展工具', 'Extension tools'),
    summary: tr('媒体生成、语音转写与联网服务', 'Media generation, transcription and web services'),
    description: tr(
      '管理扩展工具的默认启用方式、服务与账户。',
      'Manage default tool delivery, services and accounts for extensions.',
    ),
  },
  {
    id: 'mcp',
    group: 'capabilities',
    icon: 'mcp',
    label: 'MCP',
    summary: tr('会话可以调用的 MCP 服务器', 'MCP servers sessions can call'),
    description: tr(
      '智能体在会话的 Shell 里调用这些服务器。保存后从下一次调用开始生效。',
      "Servers the agent calls from a session's shell. Saved changes apply from the next call.",
    ),
  },
  {
    id: 'skills',
    group: 'capabilities',
    icon: 'skill',
    label: tr('Skill', 'Skills'),
    summary: tr('智能体按需查找和读取的 Skill', 'Skills the agent finds and reads as needed'),
    description: tr(
      '智能体在会话的 Shell 里查找和读取这些 Skill。保存后从下一条命令开始生效。',
      "Skills the agent finds and reads from a session's shell. Saved changes apply from the next command.",
    ),
  },
  {
    id: 'terminal',
    group: 'environment',
    icon: 'terminal',
    label: tr('终端', 'Terminal'),
    summary: tr('Shell、持久化、字号与配色', 'Shell, persistence, font and colors'),
    description: tr('交互终端的连接与外观。', 'Connection and appearance of interactive terminals.'),
  },
  {
    id: 'network',
    group: 'environment',
    icon: 'network',
    label: tr('网络', 'Network'),
    summary: tr('各服务共用的网络代理', 'Shared network proxy'),
    description: tr(
      '账户登录、模型、搜索、网页读取和 MCP 共用的代理设置。',
      'Proxy settings shared by account sign-in, models, search, webpage readers and MCP.',
    ),
  },
  {
    id: 'ui',
    group: 'environment',
    icon: 'appearance',
    label: tr('界面', 'Interface'),
    summary: tr('外观、通知与本地偏好', 'Appearance, notifications and preferences'),
    description: tr(
      '外观、输入与本地数据，只保存在这个浏览器中。',
      'Appearance, input and local data, stored in this browser only.',
    ),
  },
  {
    id: 'shortcuts',
    group: 'environment',
    icon: 'keyboard',
    label: tr('快捷键', 'Keyboard shortcuts'),
    summary: tr('按键绑定、发送方式与浏览器快捷键', 'Bindings, sending and browser shortcuts'),
    description: tr('自定义快捷键，只保存在这个浏览器中。', 'Customize shortcuts, stored in this browser only.'),
  },
  {
    id: 'debug',
    group: 'environment',
    icon: 'diagnostics',
    label: tr('调试', 'Debug'),
    summary: tr('连接诊断与引导预览', 'Diagnostics and setup preview'),
    description: tr(
      '检查与服务器的连接，预览首次使用引导。这里不会修改任何配置。',
      'Check the connection to the server and preview the first-run setup. Nothing here changes your configuration.',
    ),
  },
]);

export { extensionSections } from '../../extensions/settings.ts';
