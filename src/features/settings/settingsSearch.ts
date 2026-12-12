// Index static labels and aliases, never user-entered values, file paths or credentials.
type Section = { id: string; label: string; summary: string };
// target is a fixed data-setting ID, scoped to this page.
type Field = [target: string, zh: string, en: string, aliases?: string];
const fields: Record<string, Field[]> = {
  service: [
    ['model', '默认模型与思考强度', 'Default model and reasoning effort', '推理强度'],
    ['cwd', '工作目录', 'Working directory', '自动 专属工作区 workspace cwd'],
    ['instructions', '固定提示词', 'Instructions', 'system prompt'],
    ['compaction', '上下文压缩', 'Context compaction', '自动压缩 触发阈值 分段 目标 tokens'],
  ],
  tools: [
    ['execution', '工具执行方式', 'Tool execution', '并行 串行 parallel serial'],
    ['background', '有新消息时将工具转入后台', 'Background tools for new messages'],
    ['shell', 'Shell', 'Shell', '脚本 执行引擎 JavaScript'],
    [
      'script',
      '脚本权限',
      'Script permissions',
      '白名单 读取 搜索 删除 workspace blobs memory WISH_MEMORY 共享记忆 目录 JavaScript Boa allowlist',
    ],
    [
      'builtin',
      '内置工具',
      'Built-in tools',
      'Browser 浏览器 Blob 会话文件 History 历史 Session Task Ask User 提问 任务',
    ],
    ['extensions', '扩展工具权限', 'Extension access', '图片生成 联网搜索 网页读取 command delivery 命令 提供方式'],
    ['mcp', 'MCP 权限', 'MCP access'],
    ['skills', 'Skill 权限', 'Skill access', '技能'],
  ],
  environment: [
    ['program', '智能体 Shell', 'Agent shell', '程序 执行命令 Bash Zsh'],
    ['args', '启动参数', 'Arguments'],
    ['env', '预置环境变量', 'Preset environment variables', 'env'],
    ['proxy', 'Shell 跟随网络代理', 'Shell network proxy'],
    ['browser', '浏览器可执行文件路径', 'Browser executable', 'Chromium'],
  ],
  accounts: [
    [
      'accounts',
      '登录与凭据',
      'Sign-in and credentials',
      '登录代理 API Key 密钥 token OAuth login proxy 订阅 账户名称',
    ],
  ],
  providers: [
    [
      'providers',
      '模型提供商',
      'Model providers',
      '接口地址 Base URL endpoint 认证 Authentication 模型列表 上下文上限 输出上限 Context limit Max output tokens',
    ],
  ],
  extensions: [
    ['image_generation', '图片生成', 'Image generation', '图片 生图 图像 provider API Key'],
    ['fetch', '网页读取', 'Web fetch', 'reader 网页阅读'],
    ['search', '联网搜索', 'Web search', '搜索提供商'],
  ],
  mcp: [
    [
      'servers',
      'MCP 服务器',
      'MCP servers',
      '命令 Command 环境变量 Environment variables 身份验证 Authentication 代理 Proxy',
    ],
  ],
  skills: [
    ['folders', 'Skill 目录', 'Skill folders', '路径 directory'],
    ['browse', '浏览 Skill', 'Browse skills', '技能'],
  ],
  ui: [
    ['theme', '主题', 'Theme', '深色 浅色 dark light'],
    ['text', '文字大小', 'Text size', '字号 字体 font'],
    ['language', '语言', 'Language', '中文 English'],
  ],
  behavior: [
    ['images', '总是使用原图', 'Always use original images'],
    ['notifications', '后台会话通知', 'Background session notifications'],
    ['awake', '保持屏幕唤醒', 'Keep awake'],
    ['homepage', '侧栏浏览器默认主页', 'Sidebar browser homepage', 'home page google'],
  ],
  application: [
    ['version', '当前版本', 'Version'],
    ['update', '检查更新', 'Check for updates', 'Web'],
    ['install', '安装 Wish', 'Install Wish', 'PWA'],
    ['clear', '清除本地数据', 'Clear local data', '缓存 偏好 cache'],
  ],
  shortcuts: [
    [
      'keymap',
      '键位绑定',
      'Key bindings',
      '键盘 按键 快捷键 shortcuts Tab Shift Ctrl Command 侧栏 sidebar 搜索 search 会话 session 高级 导航 命令面板 序列 间隔 聚焦 退出 滚动 临时对话 advanced navigation command palette sequence interval focus escape scroll btw side question compact model effort',
    ],
    ['send', '按 Enter 发送消息', 'Send with Enter', '发送方式'],
    ['gestures', '触摸手势', 'Touch gestures', '双指 上滑 下滑 命令面板 快速切换 swipe two finger'],
    [
      'browser',
      '浏览器快捷键',
      'Browser shortcuts',
      '查找 光标浏览 打印 保存 开发者工具 find caret browsing print save developer tools F3 F7 F12',
    ],
  ],
  terminal: [
    ['engine', '终端引擎', 'Terminal engine', 'WebGL WebGPU xterm restty'],
    ['connection', '交互终端连接', 'Interactive terminal', 'shell tmux zellij 持久化 persistence'],
    ['colors', '终端外观', 'Terminal appearance', '字号 主题 配色 font theme colors'],
  ],
  network: [
    [
      'server',
      '服务器代理',
      'Server proxy',
      '网络代理 代理模式 系统环境变量 地址 用户名 密码 直连 network proxy mode system environment variables URL username password direct',
    ],
    ['device', '本机代理', 'Device proxy', '设备 Android'],
  ],
  debug: [
    ['activity', '调试模式与用户行为日志', 'Debug mode and activity log', '记录 导出 record export'],
    ['scroll', '卡死记录', 'Stall records', '滚动 scroll freeze'],
    ['diagnostics', '连接诊断', 'Connection diagnostics'],
    ['styles', '样式预览', 'Style preview', '卡片 会话消息 队列弹窗 cards session messages queue popover'],
    ['onboarding', '首次使用引导', 'First-run setup', '初始引导 onboarding'],
    ['icons', '图标库', 'Icon library'],
  ],
};
const normalize = (text: string) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s_-]+/g, ' ')
    .trim();
interface SearchContext {
  translate?: (zh: string, en: string) => string;
  available?: (page: string, target: string) => boolean;
}
export function searchSettings<T extends Section>(sections: T[], query: string, context: SearchContext = {}) {
  const words = normalize(query).split(' ').filter(Boolean);
  const matches = (text: string) => words.every((w) => normalize(text).includes(w));
  return sections
    .flatMap((section) => {
      const category = { ...section, target: '', resultLabel: section.label, searchHint: section.summary, rank: 0 };
      if (!words.length || matches(section.label)) return [category];
      const items = (fields[section.id] ?? [])
        .filter(
          ([target, zh, en, aliases]) =>
            context.available?.(section.id, target) !== false &&
            matches(`${section.label} ${zh} ${en} ${aliases ?? ''}`),
        )
        .map(([target, zh, en]) => ({
          ...section,
          target,
          resultLabel: context.translate?.(zh, en) ?? zh,
          searchHint: zh + ' ' + en,
          rank: matches(zh + ' ' + en) ? 1 : 2,
        }));
      return items.length ? items : matches(section.label + ' ' + section.summary) ? [{ ...category, rank: 3 }] : [];
    })
    .sort((a, b) => a.rank - b.rank);
}
