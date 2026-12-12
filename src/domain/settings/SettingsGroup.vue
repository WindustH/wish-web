<script setup lang="ts">
defineProps<{ title: string; note?: string; scope?: string }>();
</script>
<template>
  <section class="set-section">
    <header class="set-section-head">
      <h3>
        {{ title }}<small v-if="scope" class="settings-scope">{{ scope }}</small>
      </h3>
      <p v-if="note">{{ note }}</p>
    </header>
    <div class="set-card"><slot /></div>
    <slot name="after" />
  </section>
</template>
