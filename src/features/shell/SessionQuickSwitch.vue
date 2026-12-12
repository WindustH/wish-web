<script setup lang="ts">
import SessionCommandPalette from '../sessions/SessionCommandPalette.vue';
import { quickSwitchOpen } from './quickSwitch.ts';
</script>

<template>
  <SessionCommandPalette v-if="quickSwitchOpen" initial-scope="sessions" @close="quickSwitchOpen = false" />
</template>
