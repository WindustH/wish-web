<script setup lang="ts">
import { record } from '../validation.ts';
import { computed } from 'vue';
import { tr } from '../../../core/i18n/tr.ts';
const props = defineProps<{ output: Record<string, unknown> }>();
const results = computed(() =>
  (Array.isArray(props.output.results) ? props.output.results : []).map(record).filter(Boolean),
);
function href(value: unknown) {
  if (typeof value !== 'string') return undefined;
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) ? url.href : undefined;
  } catch {
    return undefined;
  }
}
function source(item: Record<string, unknown> | undefined) {
  const url = href(item?.url);
  const site = item?.site || (url ? new URL(url).hostname : undefined);
  return [site, item?.published].filter((value) => typeof value === 'string' && value).join(' · ');
}
</script>
<template>
  <section class="web-result">
    <p v-if="typeof output.provider === 'string'" class="detail-muted">{{ output.provider }}</p>
    <p
      v-for="(warning, index) in Array.isArray(output.warnings)
        ? output.warnings.filter((value) => typeof value === 'string')
        : []"
      :key="`warning:${index}`"
      role="status"
    >
      {{ warning }}
    </p>
    <article v-for="(item, index) in results" :key="index">
      <a v-if="href(item?.url)" :href="href(item?.url)" target="_blank" rel="noopener noreferrer">{{
        item?.title || item?.url
      }}</a>
      <small v-if="source(item)">{{ source(item) }}</small>
      <p>{{ item?.snippet ?? item?.description ?? item?.content }}</p>
    </article>
    <template v-if="output.content || output.text">
      <strong v-if="typeof output.title === 'string' && output.title">{{ output.title }}</strong>
      <p>{{ output.content ?? output.text }}</p>
      <small v-if="typeof output.next_cursor === 'string' && output.next_cursor" class="detail-muted">
        {{ tr('仅显示部分网页内容，还有后续内容可读取。', 'Partial page. More content is available.') }}
      </small>
    </template>
    <pre v-if="!results.length && !output.content && !output.text">{{ JSON.stringify(output, null, 2) }}</pre>
  </section>
</template>
<style scoped>
.web-result {
  display: grid;
  gap: 12px;
  min-width: 0;
}
article {
  display: grid;
  gap: 4px;
  min-width: 0;
}
article > small {
  color: var(--fg-subtle);
  line-height: 1.5;
  overflow-wrap: anywhere;
}
p,
pre {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  margin: 4px 0 0;
  max-height: 480px;
  overflow: auto;
}
a {
  overflow-wrap: anywhere;
}
</style>
