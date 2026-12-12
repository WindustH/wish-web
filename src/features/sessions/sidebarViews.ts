import { isNativeApp } from '../../platform/native.ts';
import { computed } from 'vue';
import { i18n } from '../../core/i18n/index.ts';
import { tr } from '../../core/i18n/tr.ts';

export const hasDeviceBrowser =
  isNativeApp() &&
  !/iPad|iPhone|iPod/.test(navigator.userAgent) &&
  !(navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export type SessionPanel =
  | 'library'
  | 'explorer'
  | 'overview'
  | 'context'
  | 'settings'
  | 'background'
  | 'terminal'
  | 'subagents'
  | 'side-question'
  | 'browser';
export const sidebarViews = computed(() => [
  { key: 'library' as const, icon: 'library', label: i18n.t('library.title') },
  { key: 'explorer' as const, icon: 'folder', label: tr('本地文件', 'File Explorer') },
  { key: 'overview' as const, icon: 'info', label: tr('概览', 'Overview') },
  { key: 'context' as const, icon: 'context', label: tr('上下文', 'Context') },
  { key: 'settings' as const, icon: 'tune', label: tr('会话设置', 'Session settings') },
  { key: 'background' as const, icon: 'briefcase', label: tr('后台任务', 'Background tasks') },
  { key: 'terminal' as const, icon: 'terminal', label: tr('终端', 'Terminal') },
  { key: 'subagents' as const, icon: 'subagent', label: i18n.t('tasks.subagents') },
  { key: 'side-question' as const, icon: 'side-question', label: tr('临时对话', 'Side Question') },
  ...(hasDeviceBrowser ? [{ key: 'browser' as const, icon: 'browser', label: tr('浏览器', 'Browser') }] : []),
]);
