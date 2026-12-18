<script setup lang="ts">
import { tr } from '../../core/i18n/tr.ts';
// The diagram is a type mark, not a reconstruction of the user's choices.
// A branch can exclude many nodes: answered/total is NOT a completion ratio.
defineProps<{ summary?: { answered: number; total: number } }>();
</script>

<template>
  <span class="elicit-cover" aria-hidden="true">
    <svg viewBox="0 0 144 78" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round">
      <path
        d="M20 40 H34 Q41 40 41 33 V23 Q41 16 48 16 H66 M20 40 H34 Q41 40 41 47 V55 Q41 62 48 62 H66 M66 40 H86 Q93 40 93 47 V55 Q93 62 100 62 H123 M66 40 H86 Q93 40 93 33 V23 Q93 16 100 16 H123"
      />
      <g class="leaf">
        <rect x="55" y="11" width="22" height="10" rx="4" />
        <rect x="55" y="57" width="22" height="10" rx="4" />
        <rect x="112" y="11" width="22" height="10" rx="4" />
        <rect x="112" y="57" width="22" height="10" rx="4" />
      </g>
      <g class="route">
        <path d="M20 40H122" stroke-width="2.3" />
        <circle cx="19" cy="40" r="6" fill="currentColor" />
        <rect x="52" y="33" width="28" height="14" rx="5" fill="var(--accent-soft)" />
        <path d="M61 40h10" />
        <circle cx="123" cy="40" r="9" stroke="none" fill="var(--accent-soft)" />
        <circle cx="123" cy="40" r="5" fill="var(--bg-raised)" stroke-width="2.2" />
      </g>
    </svg>
    <span v-if="summary" class="counts">
      <span>{{ tr(`已答 ${summary.answered}`, `${summary.answered} answered`) }}</span>
      <span>{{ tr(`共 ${summary.total} 题`, `${summary.total} total`) }}</span>
    </span>
  </span>
</template>
<style scoped>
.elicit-cover {
  position: absolute;
  inset: 0;
  display: grid;
  grid-template-rows: minmax(0, 1fr) auto;
  container-type: inline-size;
  pointer-events: none;
  background-color: var(--bg-raised);
  background-image: radial-gradient(color-mix(in srgb, var(--line-strong) 58%, transparent) 0.65px, transparent 0.85px);
  background-size: 9px 9px;
  color: var(--line-strong);
}
svg {
  width: 91%;
  height: 100%;
  justify-self: center;
  overflow: visible;
}
.leaf {
  fill: var(--bg-overlay);
}
.route {
  color: var(--accent);
}
.counts {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 3px;
  padding: 4cqw 8cqw;
  line-height: 1.2;
  font-size: clamp(9px, 7.6cqw, 12px);
  font-weight: 500;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
  color: var(--fg-subtle);
  background: var(--bg-group);
  border-top: 1px solid var(--line);
}
.counts span:first-child {
  color: var(--accent);
}
@container (width < 96px) {
  .counts {
    display: none;
  }
}
</style>
