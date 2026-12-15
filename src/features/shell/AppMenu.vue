<script setup lang="ts">
// The app's own places - settings, statistics, sessions and data, account status - and signing
// out, in one menu.
// On a desktop it opens from the foot of the sidebar, which names the server; on a phone from a
// button at the top right of the start page.
import { computed, ref } from 'vue';
import { useShortcutHint } from '../../ui/composables/useShortcutHint.ts';
import { useRouter } from 'vue-router';
import Icon from '../../ui/components/Icon.vue';
import BadgedIcon from '../../ui/components/BadgedIcon.vue';
import { openNotifications, unread, ongoing } from '../../ui/toast.ts';
import Menu from '../../ui/components/Menu.vue';
import type { MenuItem } from '../../ui/menuTypes.ts';
import SignOutDialog from '../connection/SignOutDialog.vue';
import AccountMini from '../account/AccountMini.vue';
import { helpOpen } from './help.ts';
import { accountDialogOpen } from '../account/accountDialog.ts';
import { serverName } from '../../core/connection.ts';
import { i18n } from '../../core/i18n/index.ts';
import { tr } from '../../core/i18n/tr.ts';

const props = defineProps<{ placement: 'sidebar' | 'header' }>();
const router = useRouter();
const signingOut = ref(false);
const server = serverName();
const helpShortcut = useShortcutHint('openHelp');
const settingsShortcut = useShortcutHint('openSettings');
const items = computed<MenuItem[]>(() => [
  {
    key: 'settings',
    icon: 'settings',
    label: i18n.t('nav.settings'),
    shortcut: props.placement === 'sidebar' ? settingsShortcut.label.value : undefined,
  },
  { key: 'stats', icon: 'stats', label: i18n.t('nav.stats') },
  { key: 'data', icon: 'storage', label: tr('存储', 'Storage') },
  { key: 'notification', label: tr('通知中心', 'Notifications') },
  { key: 'account', icon: 'account', label: tr('账户状态', 'Account status') },
  {
    key: 'help',
    icon: 'question',
    label: tr('帮助', 'Help'),
    shortcut: props.placement === 'sidebar' ? helpShortcut.label.value : undefined,
  },
  { key: 'sign-out', icon: 'log-out', label: tr('退出登录', 'Sign out'), separator: true },
]);
function choose(key: string) {
  if (key === 'settings') void router.push('/settings');
  else if (key === 'stats') void router.push('/stats');
  else if (key === 'data') void router.push('/data');
  else if (key === 'notification') openNotifications();
  // A phone shows account status as a page of its own; a desktop as a window over the app.
  else if (key === 'account' && props.placement === 'header') void router.push('/account');
  else if (key === 'account') accountDialogOpen.value = true;
  else if (key === 'help') helpOpen.value = true;
  else if (key === 'sign-out') signingOut.value = true;
}
</script>

<template>
  <Menu
    :items="items"
    :heading="server"
    content-class="app-menu"
    :side="placement === 'sidebar' ? 'top' : 'bottom'"
    :align="placement === 'sidebar' ? 'start' : 'end'"
    @select="choose"
  >
    <template #label="{ item }">
      <span v-if="item.key === 'notification'" class="app-menu-notifications">
        <BadgedIcon name="bell" :count="unread" :dot="!!ongoing.length" />
        {{ item.label }}
        <span v-if="unread" class="visually-hidden">{{ tr(`${unread} 条未读`, `${unread} unread`) }}</span>
        <span v-if="ongoing.length" class="visually-hidden">{{
          tr(`${ongoing.length} 项进行中`, `${ongoing.length} ongoing`)
        }}</span>
      </span>
      <template v-else>{{ item.label }}</template>
    </template>
    <template #trigger>
      <button v-if="placement === 'sidebar'" type="button" class="app-menu-row">
        <span class="visually-hidden">{{ tr(`菜单 · ${server}`, `Menu · ${server}`) }}</span>
        <AccountMini />
        <Icon name="chevrons-up-down" class="app-menu-chevron" />
      </button>
      <button v-else type="button" class="btn ghost icon-only app-menu-button" :aria-label="tr('菜单', 'Menu')">
        <Icon name="menu" />
      </button>
    </template>
  </Menu>
  <SignOutDialog :open="signingOut" @close="signingOut = false" />
</template>

<style>
.app-menu-row {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  height: var(--sl-menu-height);
  padding: 0 10px;
  border: 1px solid color-mix(in srgb, var(--line-strong) 75%, transparent);
  border-radius: 16px;
  background-color: color-mix(in srgb, var(--bg-raised) 95%, transparent);
  box-shadow: 0 1px 2px rgb(0 0 0 / 4%);
  color: var(--fg);
  font: inherit;
  font-size: 13.5px;
  text-align: left;
  cursor: pointer;
  transition: background-color var(--dur-fast);
}
@media (hover: hover) {
  .app-menu-row:hover {
    background: var(--bg-hover);
  }
}
.app-menu-row:focus-visible,
.app-menu-row[data-state='open'] {
  background: var(--bg-hover);
}
.app-menu-chevron {
  flex: none;
  width: 15px;
  height: 15px;
  color: var(--fg-subtle);
}
.app-menu.menu-pop {
  width: max-content;
  min-width: 176px;
  max-width: min(280px, calc(100vw - 24px));
}
.app-menu-notifications {
  display: flex;
  align-items: center;
}
.app-menu .menu-item,
.app-menu-notifications {
  gap: 16px;
}
.app-menu .badged-icon {
  color: var(--fg-muted);
}
.app-menu .menu-item[data-highlighted] {
  --badge-surface: var(--bg-hover);
}
</style>
