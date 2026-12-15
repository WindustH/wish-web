<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { directoriesList } from '../../core/api/endpoints.ts';
import type { DirectoryListing } from '../../core/api/types.ts';
import { describeError } from '../../core/i18n/errorMessages.ts';
import { tr } from '../../core/i18n/tr.ts';
import Icon from '../../ui/components/Icon.vue';
import FileTypeIcon from '../../ui/components/FileTypeIcon.vue';
import Modal from '../../ui/components/Modal.vue';

interface BreadcrumbSegment {
  label: string;
  /** Full local directory path to list when clicked (for local linked files) */
  dirPath?: string;
  /** True for the final filename segment */
  isFile?: boolean;
  /** Highlighted name inside the opened directory menu */
  activeChild?: string;
}

const props = defineProps<{
  name: string;
  mime?: string;
  linkedPath?: string | null;
  workingDirectory?: string | null;
  folderName?: string;
  mobile: boolean;
}>();

const emit = defineEmits<{
  selectLocalFile: [path: string, name: string, background?: boolean];
  openLibrary: [];
}>();

const navRef = ref<HTMLElement>();
const fadeLeft = ref(false);
const fadeRight = ref(false);
let pinnedRight = true;
let navResizeObserver: ResizeObserver | undefined;
const dropdownOpen = ref(false);
const dropdownIndex = ref(-1);
const dropdownStyle = ref<Record<string, string>>({});
const dropdownFilter = ref('');
const browsePath = ref('');
const browseHistory = ref<string[]>([]);
const listing = ref<DirectoryListing | null>(null);
const loading = ref(false);
const loadError = ref('');
const activeHighlight = ref('');
let loadSeq = 0;

function splitPath(raw: string): { root: string; sep: string; parts: string[] } {
  const isWin = /^[A-Za-z]:[\\/]/.test(raw);
  const sep = isWin && !raw.includes('/') ? '\\' : '/';
  const normalized = raw.replace(/[\\/]+$/, '');
  if (isWin) {
    const drive = normalized.slice(0, 2);
    const rest = normalized.slice(2).replace(/^[\\/]+/, '');
    return { root: drive + sep, sep, parts: rest ? rest.split(/[\\/]+/) : [] };
  }
  const rest = normalized.replace(/^\/+/, '');
  return { root: '/', sep, parts: rest ? rest.split('/') : [] };
}

function joinPath(root: string, sep: string, parts: string[]): string {
  if (!parts.length) return root;
  return root === '/' ? '/' + parts.join('/') : root.replace(/[\\/]+$/, '') + sep + parts.join(sep);
}

const segments = computed<BreadcrumbSegment[]>(() => {
  const full = props.linkedPath?.trim();
  if (!full) {
    const out: BreadcrumbSegment[] = [{ label: tr('文件库', 'Library') }];
    if (props.folderName) out.push({ label: props.folderName });
    out.push({ label: props.name, isFile: true });
    return out;
  }
  const parsed = splitPath(full);
  if (!parsed.parts.length) {
    return [{ label: props.name || full, isFile: true }];
  }
  const fileName = parsed.parts[parsed.parts.length - 1];
  const dirParts = parsed.parts.slice(0, -1);

  // Anchor at session working directory so paths read like `wish > wish-web > src > ...`
  let startIndex = 0;
  const cwd = props.workingDirectory?.trim();
  if (cwd) {
    const cwdParsed = splitPath(cwd);
    if (
      cwdParsed.root.toLowerCase() === parsed.root.toLowerCase() &&
      cwdParsed.parts.length > 0 &&
      cwdParsed.parts.length <= dirParts.length &&
      cwdParsed.parts.every((part, i) => dirParts[i] === part)
    ) {
      // Include the workspace root folder itself (e.g. `wish`) as the first segment
      startIndex = cwdParsed.parts.length - 1;
    }
  } else if (dirParts.length > 4) {
    startIndex = dirParts.length - 4;
  }

  const out: BreadcrumbSegment[] = [];
  for (let i = startIndex; i < dirParts.length; i++) {
    const parentDir = joinPath(parsed.root, parsed.sep, dirParts.slice(0, i));
    const currentDir = joinPath(parsed.root, parsed.sep, dirParts.slice(0, i + 1));
    out.push({
      label: dirParts[i],
      dirPath: i === startIndex ? currentDir : parentDir,
      activeChild: i === startIndex ? (dirParts[i + 1] ?? fileName) : dirParts[i],
    });
  }
  // Clicking the filename itself browses its parent directory with this file highlighted!
  const parentOfFile = joinPath(parsed.root, parsed.sep, dirParts);
  out.push({
    label: fileName || props.name,
    dirPath: parentOfFile,
    isFile: true,
    activeChild: fileName,
  });
  return out;
});

function updateOverflow() {
  const el = navRef.value;
  if (!el) {
    fadeLeft.value = false;
    fadeRight.value = false;
    return;
  }
  const maxScroll = el.scrollWidth - el.clientWidth;
  if (maxScroll <= 1) {
    fadeLeft.value = false;
    fadeRight.value = false;
    return;
  }
  fadeLeft.value = el.scrollLeft > 1;
  fadeRight.value = el.scrollLeft < maxScroll - 1;
}

function scrollToRightEdge() {
  const el = navRef.value;
  if (!el) return;
  el.scrollLeft = Math.max(0, el.scrollWidth - el.clientWidth);
  updateOverflow();
}

function onNavScroll() {
  const el = navRef.value;
  if (!el) return;
  const maxScroll = el.scrollWidth - el.clientWidth;
  pinnedRight = maxScroll <= 1 || el.scrollLeft >= maxScroll - 2;
  updateOverflow();
}

function onNavWheel(event: WheelEvent) {
  const el = navRef.value;
  if (!el || el.scrollWidth <= el.clientWidth + 1) return;
  if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
    event.preventDefault();
    const before = el.scrollLeft;
    el.scrollLeft += event.deltaY;
    if (el.scrollLeft !== before) {
      if (dropdownOpen.value) closeDropdown();
      onNavScroll();
    }
  }
}

// Keep the rightmost filename revealed when the path changes, actions teleport in, or the sidebar resizes.
watch(
  navRef,
  (el) => {
    navResizeObserver?.disconnect();
    navResizeObserver = undefined;
    if (!el) {
      fadeLeft.value = false;
      fadeRight.value = false;
      return;
    }
    navResizeObserver = new ResizeObserver(() => {
      if (pinnedRight) scrollToRightEdge();
      else updateOverflow();
    });
    navResizeObserver.observe(el);
    void nextTick(() => {
      if (pinnedRight) scrollToRightEdge();
      else updateOverflow();
    });
  },
  { immediate: true, flush: 'post' },
);

watch(
  [segments, () => props.mobile],
  async () => {
    pinnedRight = true;
    await nextTick();
    scrollToRightEdge();
  },
  { immediate: true, flush: 'post' },
);

async function fetchDirectory(path: string) {
  const seq = ++loadSeq;
  browsePath.value = path;
  loading.value = true;
  loadError.value = '';
  try {
    const result = await directoriesList(path, true);
    if (seq !== loadSeq) return;
    listing.value = result;
  } catch (err) {
    if (seq !== loadSeq) return;
    listing.value = null;
    loadError.value = describeError(err).message;
  } finally {
    if (seq === loadSeq) loading.value = false;
  }
}

async function openSegment(index: number, event: MouseEvent) {
  const seg = segments.value[index];
  if (!seg) return;
  if (!seg.dirPath) {
    emit('openLibrary');
    return;
  }
  if (dropdownOpen.value && dropdownIndex.value === index) {
    closeDropdown();
    return;
  }
  dropdownIndex.value = index;
  dropdownFilter.value = '';
  browseHistory.value = [];
  activeHighlight.value = seg.activeChild || '';
  if (!props.mobile) {
    const trigger = event.currentTarget as HTMLElement | null;
    const rect = trigger?.getBoundingClientRect();
    if (rect) {
      const maxLeft = Math.max(8, window.innerWidth - 296);
      dropdownStyle.value = {
        left: `${Math.min(maxLeft, Math.max(8, rect.left))}px`,
        top: `${Math.min(window.innerHeight - 120, rect.bottom + 4)}px`,
      };
    }
  }
  dropdownOpen.value = true;
  await fetchDirectory(seg.dirPath);
}

function closeDropdown() {
  dropdownOpen.value = false;
  dropdownIndex.value = -1;
  dropdownFilter.value = '';
  loadSeq++;
}

function enterSubdirectory(name: string) {
  if (!listing.value) return;
  const base = listing.value.path;
  const sep = base.includes('\\') && !base.includes('/') ? '\\' : '/';
  const next = base.endsWith(sep) ? base + name : base + sep + name;
  browseHistory.value.push(base);
  dropdownFilter.value = '';
  activeHighlight.value = '';
  void fetchDirectory(next);
}

function goUpDirectory() {
  const previous = browseHistory.value.pop();
  if (previous) {
    dropdownFilter.value = '';
    void fetchDirectory(previous);
    return;
  }
  if (listing.value?.parent) {
    dropdownFilter.value = '';
    void fetchDirectory(listing.value.parent);
  }
}

function pickFile(name: string, background = false) {
  if (!listing.value) return;
  const base = listing.value.path;
  const sep = base.includes('\\') && !base.includes('/') ? '\\' : '/';
  const full = base.endsWith(sep) ? base + name : base + sep + name;
  if (!background) closeDropdown();
  emit('selectLocalFile', full, name, background);
}

const filteredDirs = computed(() => {
  const q = dropdownFilter.value.trim().toLowerCase();
  const dirs = listing.value?.directories ?? [];
  return q ? dirs.filter((d) => d.toLowerCase().includes(q)) : dirs;
});

const filteredFiles = computed(() => {
  const q = dropdownFilter.value.trim().toLowerCase();
  const files = listing.value?.files ?? [];
  return q ? files.filter((f) => f.toLowerCase().includes(q)) : files;
});

function onWindowKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && dropdownOpen.value && !props.mobile) {
    event.preventDefault();
    event.stopPropagation();
    closeDropdown();
  }
}

function onWindowPointerDown(event: PointerEvent) {
  if (!dropdownOpen.value || props.mobile) return;
  const target = event.target as HTMLElement | null;
  if (target?.closest('.fb-dropdown, .fb-nav')) return;
  closeDropdown();
}

watch(dropdownOpen, (open) => {
  if (open && !props.mobile) {
    window.addEventListener('keydown', onWindowKeydown, true);
    window.addEventListener('pointerdown', onWindowPointerDown, true);
  } else {
    window.removeEventListener('keydown', onWindowKeydown, true);
    window.removeEventListener('pointerdown', onWindowPointerDown, true);
  }
});

onBeforeUnmount(() => {
  navResizeObserver?.disconnect();
  window.removeEventListener('keydown', onWindowKeydown, true);
  window.removeEventListener('pointerdown', onWindowPointerDown, true);
});
</script>

<template>
  <div class="fb-bar" data-sheet-drag-ignore>
    <nav
      ref="navRef"
      class="fb-nav"
      :class="{ 'fade-left': fadeLeft, 'fade-right': fadeRight }"
      data-gesture-ignore
      :aria-label="tr('文件路径导航', 'File path navigation')"
      @wheel="onNavWheel"
      @scroll.passive="onNavScroll"
    >
      <template v-for="(seg, idx) in segments" :key="`${idx}:${seg.label}`">
        <Icon v-if="idx > 0" name="chevron-right" :size="12" class="fb-sep" />
        <button
          type="button"
          class="fb-seg"
          :class="{ 'is-file': seg.isFile, 'is-open': dropdownOpen && dropdownIndex === idx }"
          :title="seg.dirPath || seg.label"
          @click="openSegment(idx, $event)"
        >
          <FileTypeIcon v-if="seg.isFile" :name="seg.label" :mime="mime" :size="15" class="fb-file-icon" />
          <span>{{ seg.label }}</span>
        </button>
      </template>
    </nav>
    <div class="fb-actions">
      <slot name="actions" />
    </div>

    <!-- Desktop floating directory popover -->
    <Teleport to="body">
      <div
        v-if="dropdownOpen && !mobile"
        class="fb-dropdown"
        :style="dropdownStyle"
        role="menu"
        :aria-label="tr('目录内容', 'Directory contents')"
      >
        <div class="fb-dd-head">
          <button
            v-if="browseHistory.length || listing?.parent"
            type="button"
            class="btn ghost icon-only sm"
            :title="tr('上级目录', 'Parent folder')"
            @click="goUpDirectory"
          >
            <Icon name="arrow-left" :size="13" />
          </button>
          <input
            v-model="dropdownFilter"
            class="fb-dd-search"
            :placeholder="
              listing?.path ? listing.path.split(/[\\/]/).filter(Boolean).at(-1) || '/' : tr('筛选…', 'Filter…')
            "
            autofocus
          />
        </div>
        <div class="fb-dd-body">
          <p v-if="loading" class="fb-dd-state">{{ tr('加载中…', 'Loading…') }}</p>
          <p v-else-if="loadError" class="fb-dd-state err">{{ loadError }}</p>
          <template v-else>
            <button
              v-for="dir in filteredDirs"
              :key="`d:${dir}`"
              type="button"
              class="fb-dd-item"
              :class="{ active: dir === activeHighlight }"
              @click="enterSubdirectory(dir)"
            >
              <FileTypeIcon :name="dir" folder :size="15" class="fb-dd-folder-icon" />
              <span class="fb-dd-name">{{ dir }}</span>
              <Icon name="chevron-right" :size="12" class="fb-dd-chevron" />
            </button>
            <button
              v-for="file in filteredFiles"
              :key="`f:${file}`"
              type="button"
              class="fb-dd-item"
              :class="{ active: file === activeHighlight }"
              @mousedown="$event.button === 1 && $event.preventDefault()"
              @auxclick="$event.button === 1 && ($event.preventDefault(), pickFile(file, true))"
              @click="pickFile(file)"
            >
              <FileTypeIcon :name="file" :size="15" class="fb-dd-file-icon" />
              <span class="fb-dd-name">{{ file }}</span>
            </button>
            <p v-if="!filteredDirs.length && !filteredFiles.length" class="fb-dd-state">
              {{ tr('没有匹配项', 'No matching items') }}
            </p>
          </template>
        </div>
      </div>
    </Teleport>

    <!-- Mobile bottom picker sheet -->
    <Modal
      v-if="mobile"
      :open="dropdownOpen"
      :title="listing?.path?.split(/[\\/]/).filter(Boolean).at(-1) || tr('浏览目录', 'Browse folder')"
      sheet
      @close="closeDropdown"
    >
      <div class="fb-mobile-sheet">
        <div class="fb-mobile-bar">
          <button
            v-if="browseHistory.length || listing?.parent"
            type="button"
            class="btn ghost icon-only fb-mobile-up"
            :aria-label="tr('上级目录', 'Parent folder')"
            @click="goUpDirectory"
          >
            <Icon name="arrow-left" :size="18" />
          </button>
          <input
            v-model="dropdownFilter"
            class="input fb-mobile-search"
            :placeholder="tr('筛选当前目录…', 'Filter folder…')"
          />
        </div>
        <p v-if="listing?.path" class="fb-mobile-path">{{ listing.path }}</p>
        <div class="fb-mobile-list edge-scroll">
          <p v-if="loading" class="fb-dd-state">{{ tr('加载中…', 'Loading…') }}</p>
          <p v-else-if="loadError" class="fb-dd-state err">{{ loadError }}</p>
          <template v-else>
            <button
              v-for="dir in filteredDirs"
              :key="`md:${dir}`"
              type="button"
              class="fb-mobile-row"
              :class="{ active: dir === activeHighlight }"
              @click="enterSubdirectory(dir)"
            >
              <FileTypeIcon :name="dir" folder :size="17" class="fb-dd-folder-icon" />
              <span class="fb-dd-name">{{ dir }}</span>
              <Icon name="chevron-right" :size="15" class="fb-dd-chevron" />
            </button>
            <button
              v-for="file in filteredFiles"
              :key="`mf:${file}`"
              type="button"
              class="fb-mobile-row"
              :class="{ active: file === activeHighlight }"
              @click="pickFile(file)"
            >
              <FileTypeIcon :name="file" :size="17" class="fb-dd-file-icon" />
              <span class="fb-dd-name">{{ file }}</span>
            </button>
            <p v-if="!filteredDirs.length && !filteredFiles.length" class="fb-dd-state">
              {{ tr('没有匹配项', 'No matching items') }}
            </p>
          </template>
        </div>
      </div>
    </Modal>
  </div>
</template>

<style scoped>
.fb-bar {
  flex: none;
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 40px;
  padding: 4px 10px 4px 12px;
  border-bottom: 1px solid var(--line);
  background: var(--bg);
}
.fb-nav {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 2px;
  overflow-x: auto;
  scrollbar-width: none;
  touch-action: pan-x;
  -webkit-overflow-scrolling: touch;
}
.fb-nav::-webkit-scrollbar {
  display: none;
}
.fb-nav.fade-left {
  -webkit-mask-image: linear-gradient(to right, transparent 0, #000 24px, #000 100%);
  mask-image: linear-gradient(to right, transparent 0, #000 24px, #000 100%);
}
.fb-nav.fade-right {
  -webkit-mask-image: linear-gradient(to right, #000 0, #000 calc(100% - 24px), transparent 100%);
  mask-image: linear-gradient(to right, #000 0, #000 calc(100% - 24px), transparent 100%);
}
.fb-nav.fade-left.fade-right {
  -webkit-mask-image: linear-gradient(to right, transparent 0, #000 24px, #000 calc(100% - 24px), transparent 100%);
  mask-image: linear-gradient(to right, transparent 0, #000 24px, #000 calc(100% - 24px), transparent 100%);
}
.fb-sep {
  flex: none;
  color: var(--fg-subtle);
  opacity: 0.7;
}
.fb-seg {
  flex: none;
  height: 28px;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 0 6px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--fg-muted);
  font: 400 13px/1.35 var(--font);
  cursor: pointer;
  white-space: nowrap;
  transition:
    background var(--dur-fast),
    color var(--dur-fast);
}
.fb-seg:hover,
.fb-seg.is-open {
  background: var(--bg-hover);
  color: var(--fg);
}
.fb-seg.is-file {
  color: var(--fg);
  font-weight: 500;
}
.fb-file-icon {
  flex: none;
}
.fb-actions {
  flex: none;
  display: flex;
  align-items: center;
  gap: 2px;
}
.fb-actions :deep(.btn.icon-only) {
  width: 30px;
  height: 30px;
  min-height: 30px;
  padding: 0;
  border-radius: 8px;
}
.fb-actions :deep(.btn.icon-only .icon) {
  width: 16px;
  height: 16px;
}
.fb-actions :deep(.source-toolbar),
.fb-actions :deep(.pdf-toolbar),
.fb-actions :deep(.image-toolbar),
.fb-actions :deep(.page-inspect-actions) {
  display: inline-flex;
  align-items: center;
  flex-wrap: nowrap;
  gap: 2px;
  min-height: 0;
  padding: 0;
}
@media (max-width: 899px) {
  .fb-bar {
    min-height: 44px;
    padding: 4px 8px 4px 10px;
  }
  .fb-actions :deep(.btn.icon-only) {
    width: 34px;
    height: 34px;
    min-height: 34px;
    border-radius: 9px;
  }
  .fb-actions :deep(.btn.icon-only .icon) {
    width: 17px;
    height: 17px;
  }
}
.fb-dropdown {
  position: fixed;
  z-index: 120;
  width: 284px;
  max-height: min(420px, 60vh);
  display: flex;
  flex-direction: column;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--bg-elevated, var(--bg));
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.38);
  overflow: hidden;
}
.fb-dd-head {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 6px 8px;
  border-bottom: 1px solid var(--line);
}
.fb-dd-head :deep(.btn.icon-only) {
  width: 26px;
  height: 26px;
  min-height: 26px;
  padding: 0;
  border-radius: 6px;
}
.fb-dd-search {
  flex: 1;
  min-width: 0;
  border: 0;
  outline: none;
  background: transparent;
  color: var(--fg);
  font: 400 12.5px/1.4 var(--font);
}
.fb-dd-body {
  flex: 1;
  overflow-y: auto;
  padding: 4px;
}
.fb-dd-item {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--fg-muted);
  font: 400 13px/1.35 var(--font);
  text-align: left;
  cursor: pointer;
}
.fb-dd-item:hover,
.fb-dd-item.active {
  background: var(--bg-hover);
  color: var(--fg);
}
.fb-dd-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.fb-dd-folder-icon,
.fb-dd-file-icon,
.fb-dd-chevron {
  flex: none;
}
.fb-dd-chevron {
  color: var(--fg-subtle);
}
.fb-dd-state {
  margin: 0;
  padding: 14px 10px;
  text-align: center;
  font-size: 12.5px;
  color: var(--fg-muted);
}
.fb-dd-state.err {
  color: var(--danger);
}
.fb-mobile-sheet {
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: 70dvh;
  padding: 0 4px 8px;
}
.fb-mobile-bar {
  display: flex;
  align-items: center;
  gap: 8px;
}
.fb-mobile-up {
  flex: none;
  width: 42px;
  height: 42px;
  min-height: 42px;
  padding: 0;
  border-radius: 10px;
  border: 1px solid var(--line);
  background: var(--bg-control);
  color: var(--fg-muted);
}
.fb-mobile-up :deep(.icon) {
  width: 18px;
  height: 18px;
}
.fb-mobile-search {
  flex: 1;
  min-width: 0;
  height: 42px;
  padding: 0 12px;
  border-radius: 10px;
  box-sizing: border-box;
}
.fb-mobile-path {
  margin: 0;
  padding: 0 4px;
  font-size: 11.5px;
  color: var(--fg-subtle);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  direction: rtl;
  text-align: left;
}
.fb-mobile-list {
  --body-inset: calc(var(--window-inset) + 4px);
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.fb-mobile-row {
  width: 100%;
  min-height: 44px;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  border: 0;
  border-radius: 10px;
  background: transparent;
  color: var(--fg);
  font: 400 14px/1.35 var(--font);
  text-align: left;
}
.fb-mobile-row.active,
.fb-mobile-row:active {
  background: var(--bg-hover);
}
</style>
