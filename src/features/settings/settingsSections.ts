import { computed } from 'vue';
import { tr } from '../../core/i18n/tr.ts';

// IDs double as stable deep links. Group by intent, not the config file layout.
export const sectionGroups = computed(() => [
  { id: 'agent', label: tr('会话与智能体', 'Sessions & agents') },
  { id: 'services', label: tr('服务与扩展', 'Services & extensions') },
  { id: 'preferences', label: tr('偏好设置', 'Preferences') },
  { id: 'system', label: tr('系统', 'System') },
]);
export const scopeLabels = computed(() => ({
  defaults: tr('新会话默认', 'New sessions'),
  server: tr('服务器全局', 'Server-wide'),
  device: tr('仅此设备', 'This device'),
}));
function section(
  id: string,
  group: string,
  scope: keyof typeof scopeLabels.value | null,
  icon: string,
  label: string,
  summary: string,
) {
  return { id, group, scope, icon, label, summary };
}
export const sections = computed(() => [
  section(
    'service',
    'agent',
    'defaults',
    'service',
    tr('会话默认值', 'Session defaults'),
    tr('模型、工作目录、提示词与上下文', 'Model, workspace, instructions and context'),
  ),
  section(
    'tools',
    'agent',
    'defaults',
    'tool',
    tr('工具与权限', 'Tools & permissions'),
    tr('执行方式、脚本权限与工具开关', 'Execution, scripts and tool access'),
  ),
  section(
    'environment',
    'agent',
    'server',
    'tune',
    tr('执行环境', 'Execution environment'),
    tr('智能体的 Shell 与浏览器', 'Agent shell and browser'),
  ),
  section(
    'accounts',
    'services',
    'server',
    'key',
    tr('账户', 'Accounts'),
    tr('凭据与订阅登录', 'Credentials and sign-in'),
  ),
  section(
    'providers',
    'services',
    'server',
    'model',
    tr('模型服务', 'Model providers'),
    tr('模型连接、认证与管理', 'Connections, authentication and models'),
  ),
  section(
    'extensions',
    'services',
    'server',
    'extensions',
    tr('扩展工具', 'Extension tools'),
    tr('图片生成与联网服务', 'Image generation and web services'),
  ),
  section('mcp', 'services', 'server', 'mcp', 'MCP', tr('服务器与连接', 'Servers and connections')),
  section(
    'skills',
    'services',
    'server',
    'skill',
    tr('Skill', 'Skills'),
    tr('浏览技能与管理目录', 'Browse skills and manage folders'),
  ),
  section(
    'ui',
    'preferences',
    'device',
    'appearance',
    tr('外观与语言', 'Appearance & language'),
    tr('主题、文字大小与语言', 'Theme, text size and language'),
  ),
  section(
    'shortcuts',
    'preferences',
    'device',
    'keyboard',
    tr('输入与交互', 'Input & controls'),
    tr('发送方式、快捷键与手势', 'Sending, shortcuts and gestures'),
  ),
  section(
    'behavior',
    'preferences',
    'device',
    'bell',
    tr('通知与行为', 'Notifications & behavior'),
    tr('后台通知、原图与浏览器主页', 'Notifications, images and browser homepage'),
  ),
  section(
    'terminal',
    'preferences',
    null,
    'terminal',
    tr('终端', 'Terminal'),
    tr('交互终端连接、持久化与外观', 'Terminal connection, persistence and appearance'),
  ),
  section(
    'network',
    'system',
    null,
    'network',
    tr('网络', 'Network'),
    tr('服务器与设备代理', 'Server and device proxies'),
  ),
  section(
    'application',
    'system',
    'device',
    'storage',
    tr('应用与数据', 'App & data'),
    tr('版本、更新与本地数据', 'Version, updates and local data'),
  ),
  section(
    'debug',
    'system',
    null,
    'diagnostics',
    tr('调试与诊断', 'Debug & diagnostics'),
    tr('连接诊断与引导预览', 'Connection diagnostics and setup preview'),
  ),
]);
export { extensionSections } from '../../extensions/settings.ts';
