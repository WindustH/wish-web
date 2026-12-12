<script setup lang="ts">
// One configured item in a settings list - a model provider, an MCP server, a search provider.
// On a phone it is a row that opens its editor; on a desktop, a header with its state and actions
// (try it, edit it, delete it, and any of its own in the `actions` slot, first). What sits under the
// header - notes, details, the editor itself - comes in the default slot.
import { computed, nextTick } from 'vue';
import { tr } from '../../core/i18n/tr.ts';
import Hint from '../../ui/components/Hint.vue';
import Icon from '../../ui/components/Icon.vue';
import { useIsMobile, useMedia } from '../../ui/composables/useMedia.ts';

export type ItemState = { kind: 'ok' | 'error' | 'idle' | 'disabled'; text: string };
const props = defineProps<{
  title: string;
  // The phone row's second line; the desktop header's is the `detail` slot, or this.
  summary?: string;
  secondary?: string;
  state?: ItemState | null;
  // What the phone row shows of the state, when it differs from the header's.
  mobileState?: ItemState | null;
  // Its place in an ordered list, shown before the mark.
  position?: number;
  // The item is moved by dragging its header, or on a phone the grip at the end of its row; from the
  // keyboard, by the up and down keys on its place number or grip.
  draggable?: boolean;
  // What the actions call the item for assistive technology; the title by default.
  label?: string;
  editHint: string;
  removeHint: string;
  removeDisabled?: boolean;
  // An action that tries the item, when it has one, and whether that is under way.
  checkHint?: string;
  checking?: boolean;
  busy?: boolean;
}>();
// `grab`: a finger pressed the row's grip, to move the item; `move`: a key moved it by one place.
const emit = defineEmits<{ open: []; remove: []; check: []; grab: [event: PointerEvent]; move: [delta: number] }>();
const isMobile = useIsMobile();
const coarsePointer = useMedia('(pointer: coarse)');
const name = computed(() => props.label ?? props.title);
const phoneState = computed(() => (props.mobileState === undefined ? props.state : props.mobileState));
// A click anywhere on the header but its buttons opens the editor.
const openFrom = (event: MouseEvent) => {
  if (!(event.target as Element).closest('button')) emit('open');
};
const moveHint = computed(() => tr(`移动 ${name.value}（上下方向键）`, `Move ${name.value} (up and down keys)`));
// The list moves the item's element; the key that moved it keeps it in hand for the next press.
function moveBy(delta: number, event: KeyboardEvent) {
  const handle = event.currentTarget as HTMLElement;
  emit('move', delta);
  void nextTick(() => handle.focus());
}
</script>

<template>
  <div class="settings-item">
    <div v-if="isMobile" class="settings-item-phone">
      <button type="button" class="mobile-settings-row settings-item-row" @click="emit('open')">
        <span class="settings-item-mark"><slot name="mark" /></span>
        <span class="settings-item-phone-identity">
          {{ title }}<small v-if="summary" class="row-preview">{{ summary }}</small>
          <small v-if="secondary" class="row-preview">{{ secondary }}</small>
          <slot name="trailing" />
        </span>
        <small v-if="phoneState" class="settings-item-state" :class="phoneState.kind">{{ phoneState.text }}</small>
        <Icon name="chevron-right" />
      </button>
      <button
        v-if="draggable"
        type="button"
        class="settings-item-grip"
        :aria-label="moveHint"
        @pointerdown="emit('grab', $event)"
        @keydown.up.prevent="moveBy(-1, $event)"
        @keydown.down.prevent="moveBy(1, $event)"
      >
        <Icon name="grip" />
      </button>
    </div>
    <header v-else class="settings-item-heading" :class="{ draggable }" @click="openFrom">
      <button
        v-if="position != null && draggable"
        type="button"
        class="settings-item-position"
        :aria-label="moveHint"
        @keydown.up.prevent="moveBy(-1, $event)"
        @keydown.down.prevent="moveBy(1, $event)"
      >
        {{ position }}
      </button>
      <span v-else-if="position != null" class="settings-item-position">{{ position }}</span>
      <span class="settings-item-mark"><slot name="mark" /></span>
      <div class="settings-item-identity">
        <div class="settings-item-title">
          <h2>{{ title }}</h2>
          <span v-if="state" class="settings-item-state" :class="state.kind">{{ state.text }}</span><slot
            name="title-extra"
          />
        </div>
        <small v-if="$slots.detail || summary"
          ><slot name="detail">{{ summary }}</slot></small
        >
        <small v-if="secondary">{{ secondary }}</small>
      </div>
      <slot name="trailing" />
      <div class="settings-item-actions">
        <button
          v-if="draggable && coarsePointer"
          type="button"
          class="btn ghost icon-only"
          :aria-label="moveHint"
          @pointerdown="emit('grab', $event)"
          @keydown.up.prevent="moveBy(-1, $event)"
          @keydown.down.prevent="moveBy(1, $event)"
        >
          <Icon name="grip" />
        </button>
        <slot name="actions" />
        <Hint v-if="checkHint" :text="checkHint"
          ><button
            type="button"
            class="btn ghost icon-only"
            :disabled="checking || busy"
            :aria-label="`${checkHint} ${name}`"
            @click="emit('check')"
          >
            <Icon :name="checking ? 'loader-circle' : 'refresh-cw'" :class="{ spin: checking }" /></button
        ></Hint>
        <Hint :text="editHint"
          ><button type="button" class="btn ghost icon-only" :aria-label="`${editHint} ${name}`" @click="emit('open')">
            <Icon name="pencil" /></button
        ></Hint>
        <Hint :text="removeHint"
          ><button
            type="button"
            class="btn ghost icon-only settings-item-remove"
            :disabled="removeDisabled"
            :aria-label="`${removeHint} ${name}`"
            @click="emit('remove')"
          >
            <Icon :name="removeDisabled ? 'trash-off' : 'trash-2'" /></button
        ></Hint>
      </div>
    </header>
    <slot />
  </div>
</template>

<style scoped>
.settings-item-phone {
  min-width: 0;
  display: flex;
  align-items: stretch;
  background: var(--bg-group);
}
.settings-item-phone > .mobile-settings-row {
  flex: 1;
  min-width: 0;
}
.settings-item-grip {
  display: grid;
  place-items: center;
  flex: none;
  width: 44px;
  padding: 0;
  border: 0;
  background: none;
  color: var(--fg-faint);
  touch-action: none;
  cursor: grab;
}
.settings-item-grip .icon {
  width: 18px;
  height: 18px;
}
.settings-item {
  min-width: 0;
  border: 1px solid var(--line);
  border-radius: var(--settings-radius);
  background: var(--bg-raised);
  overflow: hidden;
}
.settings-item-heading {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px var(--settings-gutter);
  cursor: pointer;
  transition: background var(--dur-fast);
}
.settings-item-heading.draggable {
  padding-left: 12px;
  cursor: grab;
}
@media (hover: hover) {
  .settings-item-heading:hover {
    background: var(--bg-hover);
  }
}
.settings-item-position {
  flex: none;
  width: 18px;
  padding: 0;
  border: 0;
  background: none;
  color: var(--fg-faint);
  font: inherit;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  text-align: center;
}
button.settings-item-position {
  cursor: inherit;
}
.settings-item-mark {
  display: grid;
  place-items: center;
  flex: none;
  width: 40px;
  height: 40px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--bg);
  color: var(--fg-muted);
}
.settings-item-identity {
  flex: 1;
  min-width: 0;
}
.settings-item-title {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.settings-item-heading h2 {
  margin: 0;
  font-size: 15px;
  line-height: 1.4;
}
.settings-item-heading small {
  display: block;
  color: var(--fg-subtle);
  font-size: 12px;
  line-height: 1.5;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.settings-item-state {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 1px 8px 1px 7px;
  border-radius: 99px;
  font-size: 11px;
  font-weight: 500;
  line-height: 1.6;
  white-space: nowrap;
  background: var(--bg-sunken);
  color: var(--fg-subtle);
}
.settings-item-state::before {
  content: '';
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
}
.settings-item-state.ok {
  background: color-mix(in srgb, var(--ok) 13%, transparent);
  color: var(--ok);
}
.settings-item-state.error {
  background: var(--err-bg);
  color: var(--err);
}
.settings-item-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  flex: none;
}
.settings-item-remove {
  color: var(--err);
}
.settings-item-remove:disabled {
  color: var(--fg-subtle);
}
@media (hover: hover) {
  .settings-item-remove:hover:not(:disabled) {
    color: var(--err);
    background: var(--err-bg);
  }
}
@media (max-width: 899px) {
  /* A list of items is a column of cards of their own, as on a desktop: grouped rows parted by
     lines are for settings that are always there. */
  .settings-item {
    border: 0;
    border-radius: 16px;
    background: var(--bg-group);
  }
  .settings-item-row {
    overflow-wrap: anywhere;
    width: 100%;
    min-height: 64px;
    gap: 14px;
  }
  .settings-item-row .settings-item-mark {
    width: 34px;
    height: 34px;
  }
  .settings-item-row .settings-item-state {
    flex: none;
  }
}
</style>
