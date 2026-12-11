// Navigation guard and unsaved changes confirmation for settings view.
import { ref, computed, provide, watch, type Ref, type ComputedRef } from 'vue';
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router';
import { theme } from '../../core/theme/index.ts';
import { prefs } from '../../core/state/prefsSlice.ts';
import { shortcuts } from '../../core/state/shortcutsSlice.ts';
import { i18n } from '../../core/i18n/index.ts';
import { tr } from '../../core/i18n/tr.ts';
import { showError } from '../../ui/errorDialog.ts';
import { draftActionsKey } from '../../ui/composables/draftActions.ts';
import { settingsReturnKey, type ReturnChange } from './settingsReturn.ts';

import type { useDeviceProxyDraft } from './useDeviceProxyDraft.ts';

export interface SettingsGuardOptions {
  deviceProxy: ReturnType<typeof useDeviceProxyDraft>;
  isMobile: Ref<boolean>;
  busy: Ref<boolean>;
  serverDirty: ComputedRef<boolean>;
  source: Ref<string>;
  revision: Ref<string>;
  accept: (value: any) => void;
  saveConfig: () => Promise<boolean>;
}

export function useSettingsGuard(options: SettingsGuardOptions) {
  const { isMobile, serverDirty, source, revision, accept, saveConfig } = options;

  const preferenceValue = () => ({
    mode: theme.mode.value,
    locale: i18n.choice.value,
    sendOnEnter: prefs.sendOnEnter.value,
    notifyOnFailure: prefs.notifyOnFailure.value,
    keepAwake: prefs.keepAwake.value,
    originalImages: prefs.originalImages.value,
    textSize: prefs.textSize.value,
    browserHomepage: prefs.browserHomepage.value,
    shortcuts: shortcuts.value.value,
  });

  const preferenceSource = ref(JSON.stringify(preferenceValue()));
  // Desktop preferences apply immediately, including when the layout changes.
  watch(
    () => JSON.stringify(preferenceValue()),
    (value) => {
      if (!isMobile.value) preferenceSource.value = value;
    },
    { flush: 'sync' },
  );
  watch(
    isMobile,
    () => {
      preferenceSource.value = JSON.stringify(preferenceValue());
    },
    { flush: 'sync' },
  );

  const dirty = computed(
    () =>
      options.deviceProxy.dirty.value ||
      serverDirty.value ||
      (isMobile.value && JSON.stringify(preferenceValue()) !== preferenceSource.value),
  );

  function restorePreferences() {
    const value = JSON.parse(preferenceSource.value);
    theme.setMode(value.mode);
    i18n.setChoice(value.locale);
    prefs.setSendOnEnter(value.sendOnEnter);
    prefs.setNotifyOnFailure(value.notifyOnFailure);
    prefs.setKeepAwake(value.keepAwake);
    prefs.setOriginalImages(value.originalImages);
    prefs.setTextSize(value.textSize);
    if (typeof value.browserHomepage === 'string') prefs.setBrowserHomepage(value.browserHomepage);
    shortcuts.restore(value.shortcuts);
  }

  const saving = ref(false);
  async function save(): Promise<boolean> {
    if (saving.value || options.busy.value) return false;
    saving.value = true;
    try {
      if (options.deviceProxy.dirty.value && !(await options.deviceProxy.save())) return false;
      if (serverDirty.value && !(await saveConfig())) return false;
      preferenceSource.value = JSON.stringify(preferenceValue());
      return true;
    } finally {
      saving.value = false;
    }
  }

  function discardDraft() {
    options.deviceProxy.restore();
    if (source.value) accept({ config: JSON.parse(source.value), revision: revision.value });
    if (isMobile.value) restorePreferences();
  }

  provide(draftActionsKey, {
    dirty,
    busy: computed(() => options.busy.value || saving.value),
    save,
    discard: discardDraft,
  });

  const discard = ref(false);
  function discardChanges() {
    discard.value = false;
    discardDraft();
  }

  const leave = ref(false);
  const leaveBusy = ref(false);
  let answer: ((value: boolean) => void) | undefined;
  let pendingChange: ReturnChange | undefined;
  const nestedReturns = new Map<symbol, () => Promise<void>>();

  function confirmReturn(change?: ReturnChange): Promise<boolean> {
    if (!(change?.dirty?.() ?? dirty.value)) return Promise.resolve(true);
    if (answer) return Promise.resolve(false);
    pendingChange = change;
    leave.value = true;
    return new Promise((resolve) => {
      answer = resolve;
    });
  }

  function finishReturn(value: boolean) {
    leave.value = false;
    const resolve = answer;
    answer = undefined;
    pendingChange = undefined;
    resolve?.(value);
  }

  function resolveLeave(value: boolean) {
    if (leaveBusy.value) return;
    if (value) {
      if (pendingChange?.discard) {
        pendingChange.discard();
      } else {
        discardDraft();
      }
    }
    finishReturn(value);
  }

  async function saveAndReturn() {
    if (leaveBusy.value) return;
    leaveBusy.value = true;
    try {
      // A failed save reports its own error; the prompt stays open for another try.
      if (await (pendingChange?.save ?? save)()) finishReturn(true);
    } catch (e) {
      showError({ title: tr('保存失败', 'Could not save'), error: e });
    } finally {
      leaveBusy.value = false;
    }
  }

  provide(settingsReturnKey, {
    // Navigation inside mobile settings preserves the shared draft.
    confirm: (change) => (isMobile.value ? Promise.resolve(true) : confirmReturn(change)),
    save,
    register: (key, back) => {
      if (back) nestedReturns.set(key, back);
      else nestedReturns.delete(key);
    },
  });

  async function guardReturn() {
    if (isMobile.value && nestedReturns.size) {
      await [...nestedReturns.values()].at(-1)!();
      return false;
    }
    return confirmReturn();
  }

  onBeforeRouteLeave(guardReturn);
  onBeforeRouteUpdate(async (to, from) => {
    if (isMobile.value && from.query.section && !to.query.section && nestedReturns.size) {
      await [...nestedReturns.values()].at(-1)!();
      return false;
    }
    return true;
  });

  return {
    saving,
    dirty,
    save,
    discard,
    discardChanges,
    leave,
    leaveBusy,
    resolveLeave,
    saveAndReturn,
  };
}
