<script setup lang="ts">
import { useId } from 'vue';
import ToolRowLabel from './ToolRowLabel.vue';
// One switch in a settings card: what it is, a line on what it does, and the switch.
import { SwitchRoot, SwitchThumb } from 'reka-ui';

defineProps<{ name: string; icon?: string; hint?: string; hintIcon?: boolean; disabled?: boolean }>();
const hintId = useId();
const on = defineModel<boolean>({ required: true });
</script>

<template>
  <div class="set-row inline toggle-row" :class="{ inactive: disabled }">
    <ToolRowLabel :title="name" :icon="icon" :hint="hint" :hint-id="hintIcon ? hintId : undefined" />
    <span class="switch-controls"
      ><slot />
      <SwitchRoot
        v-model="on"
        class="cfg-switch"
        :aria-label="name"
        :aria-describedby="hintIcon && hint ? hintId : undefined"
        :disabled="disabled"
        ><SwitchThumb class="cfg-switch-thumb" /></SwitchRoot
    ></span>
  </div>
</template>

<style scoped>
.inactive {
  opacity: 0.55;
}
.inactive .cfg-switch {
  cursor: default;
}
.switch-controls {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
  min-width: 0;
}
</style>
