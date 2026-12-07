// Search labels and aliases only; credentials and configuration values are never indexed.
export const settingTerms: Record<string, string[]> = {
  service: [
    '默认模型 Default model',
    '提示词 Instructions System prompt',
    '工作目录 Working directory cwd',
    '上下文自动压缩 Context compaction',
    '推理强度 Reasoning effort',
  ],
  accounts: [
    'API Key 密钥 token 凭据 Credentials',
    '账户登录 OAuth Sign in',
    '账户名称 Account name',
    '登录与续期代理 Login proxy',
  ],
  providers: [
    '模型提供商 Model provider',
    '接口地址 Base URL endpoint',
    '认证 Authentication',
    '模型列表 Models',
    '上下文上限 Context limit',
    '输出上限 Max output tokens',
  ],
  extensions: [
    '图片 生图 图像 image generation provider API Key',
    '视频 video generation 分辨率 时长',
    '音频 音乐 配音 音色 audio music speech sound voice',
    '语音识别 语音转写 ASR transcription speech to text',
    '网页读取 Web fetch reader',
    '联网搜索 Web search',
    '扩展工具 Extension tools 提供方式 delivery',
  ],
  image_generation: ['图片 生图 图像 image generation provider API Key'],
  video_generation: ['视频 video generation provider API Key 分辨率 时长'],
  audio_generation: ['音频 音乐 语音 音效 配音 音色 audio music speech sound voice API Key'],
  audio_transcription: ['语音识别 语音转写 ASR transcription speech to text API Key'],
  tools: [
    'Shell 终端 执行命令 预置 环境变量 environment variables env 代理 proxy',
    '内置工具 Built-in tools',
    '工具权限 Tool permissions',
    '超时 Timeout',
  ],
  fetch: ['网页读取 Web fetch reader', '读取提供商 Reader provider'],
  search: ['联网搜索 Web search', '搜索提供商 Search provider'],
  mcp: [
    'MCP 服务器 Server',
    '命令 Command',
    '环境变量 Environment variables',
    '身份验证 Authentication',
    '使用代理 Proxy',
  ],
  skills: ['Skill 技能', '目录 路径 Directory path'],
  terminal: ['终端 terminal shell tmux zellij 持久化 字号 主题 配色 font theme colors'],
  network: [
    '网络代理 Network proxy',
    '代理模式 Proxy mode',
    '系统环境变量 Environment variables',
    '代理地址 Proxy URL',
    '用户名 密码 Username password',
    '直连 Direct connection',
  ],
  ui: [
    '主题 外观 深色 浅色 Theme appearance dark light',
    '语言 Language',
    '字体 Font',
    '通知 Notifications',
    '保持唤醒 Keep awake',
    '本地数据 Local data',
  ],
  debug: [
    '调试模式 用户行为日志 记录 导出 Debug activity log record export',
    '样式预览 卡片 会话消息 队列弹窗 Style preview cards session messages queue popover',
    '诊断 Diagnostics',
    '滚动卡死记录 Scroll freeze',
    '初始引导 Setup onboarding',
    '连接 Connection',
  ],
  shortcuts: [
    '键盘 按键 快捷键 Keyboard shortcuts keybindings Tab Shift Ctrl Command',
    '侧栏 sidebar 搜索 search 会话 session',
    '浏览器 查找 光标浏览 打印 保存 开发者工具 F3 F7 F12 browser find caret browsing print save developer tools',
    '发送 消息 Enter send',
    '触摸 手势 双指 上滑 下滑 命令面板 快速切换 touch gesture swipe two finger',
    '高级 导航 命令面板 序列 间隔 聚焦 退出 滚动 advanced navigation command palette sequence interval focus escape scroll btw compact model effort',
  ],
};
type Section = { id: string; label: string; summary: string; description: string };
const normalize = (text: string) =>
  text
    .normalize('NFKC')
    .toLocaleLowerCase()
    .replace(/[\s_-]+/g, ' ')
    .trim();
export function searchSettings<T extends Section>(sections: T[], query: string) {
  const words = normalize(query).split(' ').filter(Boolean);
  return sections
    .map((section) => {
      const terms = settingTerms[section.id] ?? [];
      const label = normalize(section.label);
      const all = normalize([section.label, section.summary, section.description, ...terms].join(' '));
      const matches = words.every((word) => all.includes(word));
      const hint =
        terms.find((term) => words.length && words.every((word) => normalize(term).includes(word))) ?? section.summary;
      const score = words.length && words.every((word) => label.includes(word)) ? 1 : 0;
      return { ...section, searchHint: hint, matches, score };
    })
    .filter((section) => section.matches)
    .sort((a, b) => b.score - a.score);
}
