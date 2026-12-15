// Hash routing (works from any static host, no server rewrites).
import { defineAsyncComponent, defineComponent, h, type Component } from 'vue';
import { isIosDevice } from './platform/native.ts';
import { markIosTraversal } from './features/shell/iosNavigation.ts';
import { createRouter, createWebHashHistory } from 'vue-router';
import SessionsView from './features/sessions/SessionsView.vue';
import { installSessionNavigation } from './features/shell/sessionNavigation.ts';
import { createBackLayers, setBackLayers } from './ui/backLayers.ts';

declare module 'vue-router' {
  interface RouteMeta {
    section?: 'sessions' | 'stats' | 'settings' | 'data';
  }
}

// Window-targeted popstate listeners run in registration order on Android Chrome.
// Install local navigation ownership BEFORE createWebHashHistory registers the router listener.
// canArm is evaluated only after router initialization, when a page or dialog adds a boundary.
const windows = createBackLayers(
  window,
  () =>
    new URL(router.options.history.createHref(router.currentRoute.value.fullPath), window.location.href).href ===
    window.location.href,
  isIosDevice(),
);
setBackLayers(windows);

// WebKit can skip a visit created after the user's tap has expired (a cold
// route import can take hundreds of ms). On iOS, commit the route during
// the tap and load its view at render time. Keep the StartChat cache key.
function page(load: () => Promise<{ default: Component }>, name?: string) {
  if (!isIosDevice()) return load;
  const view = defineAsyncComponent(load);
  return defineComponent({ name, render: () => h(view) });
}
const startChat = page(() => import('./features/sessions/StartChat.vue'), 'StartChat');

export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    {
      // The list stays mounted on desktop while the right side routes
      // between (empty) and chat; chat stays mounted across its child tabs.
      path: '/',
      meta: { section: 'sessions' },
      component: SessionsView,
      children: [
        { path: '', redirect: '/sessions' },
        { path: 'sessions', name: 'sessions', component: startChat },
        // On a phone the full list is a sheet over the home page, which stays beneath it.
        { path: 'sessions/all', name: 'all-sessions', component: startChat },
        { path: 'new', name: 'new-chat', component: startChat },
        {
          path: 's/:id',
          component: page(() => import('./features/sessions/ChatPane.vue')),
          children: [
            { path: '', name: 'chat', component: { render: () => null } },
            { path: 'info', name: 'chat-info', component: page(() => import('./features/sessions/InfoPane.vue')) },
            {
              path: 'settings',
              name: 'chat-settings',
              component: page(() => import('./features/sessions/InfoPane.vue')),
              props: { initialSection: 'settings' },
            },
          ],
        },
      ],
    },
    {
      path: '/stats',
      name: 'stats',
      meta: { section: 'stats' },
      component: page(() => import('./features/stats/StatsView.vue')),
    },
    {
      path: '/data',
      name: 'data',
      meta: { section: 'data' },
      component: page(() => import('./features/data/DataView.vue')),
    },
    // Root-owned settings screen (config editor round).
    {
      path: '/settings',
      name: 'settings',
      meta: { section: 'settings' },
      component: page(() => import('./features/settings/SettingsView.vue')),
    },
    { path: '/account', name: 'account', component: page(() => import('./features/account/AccountView.vue')) },
    { path: '/selftest', name: 'selftest', component: page(() => import('./features/selftest/SelftestView.vue')) },
    { path: '/:pathMatch(.*)*', redirect: { path: '/sessions', replace: true } },
  ],
});

const windowNavigations = new WeakMap<object, number>();
router.beforeEach(async (to, from) => {
  markIosTraversal(router, to, from);
  if (to.fullPath !== from.fullPath) windowNavigations.set(to, await windows.beforeNavigation());
});
router.afterEach((to, from, failure) => {
  const ticket = windowNavigations.get(to);
  // Crossing the desktop breakpoint turns a routed session panel into a local window and
  // normalizes its child URL. That window stays open through the normalization.
  const normalizedPanel =
    to.name === 'chat' && from.name !== 'chat' && !!to.params.id && to.params.id === from.params.id;
  if (ticket != null) windows.afterNavigation(!failure, ticket, normalizedPanel);
});
installSessionNavigation(router);
