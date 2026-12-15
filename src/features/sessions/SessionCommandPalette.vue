<script setup lang="ts">
import type { SkillMention } from '../../core/skillMentions.ts';
import { sessionPackageActions } from './sessionPackages.ts';
import type { ModelSelection } from './useSessionSelection.ts';
import { isNavigationFailure, NavigationFailureType, useRouter } from 'vue-router';
import { useIsMobile } from '../../ui/composables/useMedia.ts';
import { accountDialogOpen } from '../account/accountDialog.ts';
import MatchText from '../../ui/components/MatchText.vue';
import { computed, nextTick, onScopeDispose, ref, watch } from 'vue';
import { useQuickSwitchList } from '../../ui/composables/useQuickSwitchList.ts';
import { usePaletteSessions } from '../shell/usePaletteSessions.ts';
import { usePaletteFiles, type QuickFileSelection } from './usePaletteFiles.ts';
import { fmtBytes } from '../../core/util/fmt.ts';
import FileTypeIcon from '../../ui/components/FileTypeIcon.vue';
import Modal from '../../ui/components/Modal.vue';
import Icon from '../../ui/components/Icon.vue';
import { useModelCatalog, verifiedChoice } from '../../domain/providers/useModelCatalog.ts';
import { askBtw, btwSession } from '../../domain/chat/btwSessions.ts';
import { sessions } from '../../core/state/sessionsSlice.ts';
import { chat } from '../../core/state/chatSlice.ts';
import * as api from '../../core/api/endpoints.ts';
import { describeError } from '../../core/i18n/errorMessages.ts';
import { tr } from '../../core/i18n/tr.ts';
import { openNotifications, toast } from '../../ui/toast.ts';
import {
  commandEfforts,
  commandText,
  isPanelCommand,
  type PanelCommand,
  type SkillContext,
  type PaletteScope,
  parseSessionCommand,
  resolveCommandModel,
  validateCommandEffort,
  type CommandModel,
} from './sessionCommands.ts';
const router = useRouter();
const isMobile = useIsMobile();
const props = withDefaults(
  defineProps<{
    sessionId?: string;
    skills?: SkillContext;
    modelSelection?: ModelSelection;
    initialScope?: PaletteScope;
  }>(),
  { initialScope: 'commands' },
);
const emit = defineEmits<{
  close: [];
  skill: [skill: SkillMention];
  file: [file: QuickFileSelection];
  btw: [];
  selectModel: [value: ModelSelection];
  queue: [];
  navigate: [command: PanelCommand];
}>();
const panel = ref<InstanceType<typeof Modal>>();
const input = ref<HTMLInputElement>();
const query = ref('');
const scope = ref<PaletteScope>(props.initialScope);
const owner = computed(() => props.sessionId ?? '');
const sections = computed(
  () =>
    [
      { id: 'all', label: tr('全部', 'All') },
      { id: 'commands', label: tr('命令', 'Commands') },
      { id: 'sessions', label: tr('会话', 'Sessions') },
      ...(owner.value ? [{ id: 'files' as const, label: tr('文件', 'Files') }] : []),
    ] as const,
);
const searchingCommands = computed(() => scope.value === 'all' || scope.value === 'commands');
const sessionsOpen = computed(() => scope.value === 'all' || scope.value === 'sessions');
const filesOpen = computed(() => !!owner.value && (scope.value === 'all' || scope.value === 'files'));
// Each data source is opened lazily, then kept for this palette's lifetime.
// Filtering or switching tabs must not restart paginated reads.
const needSessions = ref(sessionsOpen.value);
const needFiles = ref(filesOpen.value);
watch(sessionsOpen, (open) => {
  if (open) needSessions.value = true;
});
watch(filesOpen, (open) => {
  if (open) needFiles.value = true;
});
const conversations = usePaletteSessions(query, needSessions);
const files = usePaletteFiles(
  query,
  needFiles,
  owner,
  computed(() => (chat.sessionId.value === owner.value ? chat.entries.value : [])),
);
const navigated = ref(false);
const placeholder = computed(() => {
  if (scope.value === 'commands') return tr('输入命令…', 'Enter a command…');
  if (scope.value === 'sessions') return tr('搜索会话、文件夹或标签…', 'Search sessions, folders or tags…');
  if (scope.value === 'files') return tr('搜索文件名或路径…', 'Search file names or paths…');
  return owner.value
    ? tr('搜索命令、会话或文件…', 'Search commands, sessions or files…')
    : tr('搜索命令或会话…', 'Search commands or sessions…');
});
const busy = ref(false);
const returningToComposer = ref(false);
const error = ref('');
const catalog = useModelCatalog(false);
let mounted = true;
onScopeDispose(() => {
  mounted = false;
});
const models = computed<CommandModel[]>(() =>
  catalog.groups.value.flatMap((group) => group.models.map((model) => ({ provider: group.provider, model }))),
);
const globalCommands = computed(() => [
  { value: 'new', label: 'new', hint: tr('打开新会话页面', 'Open a new session') },
  { value: 'config', label: 'config', hint: tr('打开设置', 'Open settings') },
  { value: 'debug', label: 'debug', hint: tr('打开调试设置', 'Open debug settings') },
  { value: 'storage', label: 'storage', hint: tr('打开存储', 'Open storage') },
  { value: 'stats', label: 'stats', hint: tr('打开统计', 'Open statistics') },
  { value: 'notification', label: 'notification', hint: tr('打开通知中心', 'Open notifications') },
  { value: 'status', label: 'status', hint: tr('打开账户面板', 'Open account status') },
  { value: 'usage', label: 'usage', hint: tr('打开账户面板', 'Open account status') },
  ...(props.skills
    ? [{ value: 'skill ', label: 'skill <name>', hint: tr('在消息中提及技能', 'Mention a skill in your draft') }]
    : []),
]);
const canConfigureModel = computed(() => Boolean(props.sessionId || props.modelSelection));
const modelCommands = computed(() => [
  {
    value: 'model ',
    label: 'model <model> [effort]',
    hint: tr('切换模型，可同时设置思考强度', 'Change model and optionally reasoning effort'),
  },
  {
    value: 'effort ',
    label: 'effort <level>',
    hint: tr('设置当前模型的思考强度', 'Set reasoning effort for the current model'),
  },
]);
const commands = computed(() =>
  !props.sessionId
    ? [...globalCommands.value, ...(props.modelSelection ? modelCommands.value : [])]
    : [
        ...globalCommands.value,
        { value: 'subagent', label: 'subagent', hint: tr('查看当前会话的子代理', 'Show session subagents') },
        { value: 'library', label: 'library', hint: tr('打开当前会话的文件库', 'Open the session library') },
        { value: 'term', label: 'term', hint: tr('打开当前会话的终端', 'Open the session terminal') },
        { value: 'task', label: 'task', hint: tr('查看后台任务', 'Show background tasks') },
        { value: 'overview', label: 'overview', hint: tr('查看会话概览', 'Show session overview') },
        { value: 'context', label: 'context', hint: tr('查看会话上下文', 'Show session context') },
        {
          value: 'queue',
          label: 'queue',
          hint: tr('本条消息等当前运行结束后再发送', 'Deliver the next message after the current run'),
        },
        {
          value: 'btw ',
          label: 'btw',
          hint: tr('在侧栏打开临时对话', 'Open Side Question in the sidebar'),
        },
        { value: 'rename ', label: 'rename <name>', hint: tr('重命名当前会话', 'Rename this session') },
        { value: 'clear', label: 'clear', hint: tr('清空当前上下文，保留历史', 'Clear context, keep history') },
        { value: 'export', label: 'export', hint: tr('导出会话', 'Export session') },
        { value: 'archive', label: 'archive', hint: tr('归档会话', 'Archive session') },
        { value: 'compact', label: 'compact', hint: tr('压缩当前上下文', 'Compact context') },
        ...modelCommands.value,
      ],
);
const navigationRoutes: Record<string, string> = {
  new: '/new',
  config: '/settings',
  debug: '/settings?section=debug',
  storage: '/data',
  stats: '/stats',
};
const commandIcons: Record<string, string> = {
  new: 'new-session',
  config: 'settings',
  debug: 'diagnostics',
  notification: 'bell',
  status: 'account',
  usage: 'account',
  storage: 'storage',
  stats: 'stats',
  subagent: 'subagent',
  library: 'library',
  term: 'terminal',
  task: 'briefcase',
  overview: 'info',
  context: 'context',
  queue: 'queue',
  btw: 'side-question',
  rename: 'pencil',
  export: 'download',
  archive: 'archive',
  clear: 'eraser',
  compact: 'compact',
  skill: 'skill',
  model: 'model',
  effort: 'effort',
};
const normalized = computed(() => commandText(query.value));
const parsed = computed(() => parseSessionCommand(query.value));
const completingSkill = computed(
  () => !!props.skills && searchingCommands.value && parsed.value.name === 'skill' && /\s/.test(normalized.value),
);
const skillOptions = ref<{ dir: string; value: string; label: string; hint: string }[]>([]);
const skillsLoading = ref(false);
const skillsError = ref('');
const skillRetry = ref(0);
// Load once per project when the argument list opens, not on each keystroke.
watch(
  [completingSkill, () => props.skills?.cwd, () => props.skills?.enabled, skillRetry],
  async ([open, cwd, enabled], _, cleanup) => {
    skillOptions.value = [];
    skillsError.value = '';
    skillsLoading.value = false;
    if (!open || !enabled) return;
    const request = new AbortController();
    cleanup(() => request.abort());
    skillsLoading.value = true;
    try {
      const result = await api.skillsList({ signal: request.signal }, cwd);
      if (!request.signal.aborted)
        skillOptions.value = result.skills
          .filter((skill) => !!skill.dir && !skill.disabled && skill.standing === 'used')
          .map((skill) => ({
            dir: skill.dir,
            value: `skill ${skill.name}`,
            label: skill.name,
            hint: [skill.category, skill.description].filter(Boolean).join(' · '),
          }));
    } catch (cause) {
      if (!request.signal.aborted) skillsError.value = describeError(cause).message;
    } finally {
      if (!request.signal.aborted) skillsLoading.value = false;
    }
  },
);
const completingModel = computed(
  () =>
    parsed.value.name === 'model' &&
    /\s/.test(normalized.value) &&
    parsed.value.args.length <= 1 &&
    !/\S\s+\S+\s+$/.test(normalized.value),
);
let loadedCatalog = false;
watch(
  () => (searchingCommands.value ? parsed.value.name : ''),
  (name) => {
    if (canConfigureModel.value && !loadedCatalog && ['model', 'effort'].includes(name)) {
      loadedCatalog = true;
      void catalog.ensure();
    }
  },
);
const choices = computed(() => {
  const { name, args } = parsed.value;
  const argumentsStarted = /\s/.test(normalized.value);
  if (completingSkill.value) {
    const term = parsed.value.question.toLowerCase();
    const rank = (label: string) => (label === term ? 0 : label.startsWith(term) ? 1 : label.includes(term) ? 2 : 3);
    return skillOptions.value
      .filter(({ label, hint }) => `${label} ${hint}`.toLowerCase().includes(term))
      .sort((a, b) => rank(a.label.toLowerCase()) - rank(b.label.toLowerCase()));
  }
  if (!props.sessionId && argumentsStarted && !(props.modelSelection && (name === 'model' || name === 'effort')))
    return [];
  if (name === 'model' && argumentsStarted) {
    if (args.length > 1 || /\S\s+\S+\s+$/.test(normalized.value)) {
      const choice = resolveCommandModel(args[0] ?? '', models.value);
      return commandEfforts(choice.length === 1 ? choice[0] : undefined)
        .filter((level) => level.toLowerCase().startsWith((args[1] ?? '').toLowerCase()))
        .map((level) => ({
          value: `model ${args[0]} ${level}`,
          label: level,
          hint: tr('思考强度', 'Reasoning effort'),
        }));
    }
    const term = (args[0] ?? '').toLowerCase();
    return models.value
      .filter(({ provider, model }) =>
        `${provider.id}/${model.id} ${provider.display_name ?? ''} ${model.display_name ?? ''}`
          .toLowerCase()
          .includes(term),
      )
      .map(({ provider, model }) => ({
        value: `model ${provider.id}/${model.id} `,
        label: model.display_name?.trim() || model.id,
        hint: provider.display_name ? `${provider.display_name} · ${provider.id}` : provider.id,
      }));
  }
  if (name === 'effort' && argumentsStarted) {
    const current = props.sessionId ? chat.snapshot.value : props.modelSelection;
    const choice = models.value.find(
      (item) => item.provider.id === current?.provider && item.model.id === current?.model,
    );
    return commandEfforts(choice)
      .filter((level) => level.toLowerCase().startsWith((args[0] ?? '').toLowerCase()))
      .map((level) => ({ value: `effort ${level}`, label: level, hint: tr('思考强度', 'Reasoning effort') }));
  }
  if (argumentsStarted) return [];
  return commands.value.filter(
    (command) =>
      command.value.startsWith(name) ||
      (name.length > 0 && !/^[a-z]+$/.test(name) && command.hint.toLocaleLowerCase().includes(name)),
  );
});
const matching = computed(() => {
  if (completingSkill.value) return parsed.value.question;
  const { name, args } = parsed.value;
  if (/\s/.test(normalized.value))
    return name === 'model' && (args.length > 1 || /\S\s+\S+\s+$/.test(normalized.value))
      ? (args[1] ?? '')
      : (args[0] ?? '');
  return name;
});
const argumentHint = computed(() => {
  const { name } = parsed.value;
  if (completingSkill.value) {
    if (!props.skills?.enabled) return tr('请先在工具设置中启用技能。', 'Enable Skills in tool settings first.');
    if (skillsLoading.value) return tr('正在读取技能…', 'Loading skills…');
    if (skillsError.value) return '';
    if (!shown.value.length) return tr('没有匹配的可用技能', 'No matching skills available');
    return '';
  }
  if (!canConfigureModel.value || !/\s/.test(normalized.value)) return '';
  if (!props.sessionId && name !== 'model' && name !== 'effort') return '';
  return (
    (
      {
        rename: tr('新名称 · 支持空格，按 Enter 保存', 'New name · Spaces allowed, Enter to save'),
        btw: tr(
          '输入临时对话问题；留空直接打开侧栏面板',
          'Ask a Side Question, or leave empty to open the sidebar tab',
        ),
        model: tr(
          '模型 [思考强度] · 同名模型使用 provider/model',
          'model [effort] · Qualify duplicate names with provider/model',
        ),
        effort: tr('输入或选择思考强度', 'Enter or select reasoning effort'),
      } as Record<string, string>
    )[name] ?? ''
  );
});
const shown = computed(() => (searchingCommands.value ? choices.value.slice(0, 80) : []));
const commandInput = computed(
  () =>
    searchingCommands.value &&
    (query.value.trimStart().startsWith(':') ||
      (/\s/.test(normalized.value) &&
        commands.value.some((item) => item.value.endsWith(' ') && item.value.trim() === parsed.value.name))),
);
const matches = computed(() => {
  const all = scope.value === 'all' && !commandInput.value;
  const commands = shown.value.slice(0, all ? 4 : undefined).map((choice, index) => ({
    kind: 'commands' as const,
    id: `session-command-option-${index}`,
    choice,
    index,
  }));
  const sessions = (sessionsOpen.value && !commandInput.value ? conversations.matches.value : [])
    .slice(0, all ? 4 : undefined)
    .map((row) => ({ kind: 'sessions' as const, id: `quick-session-${row.id}`, row }));
  const documents = (filesOpen.value && !commandInput.value ? files.matches.value : [])
    .slice(0, all ? 4 : undefined)
    .map((file) => ({ kind: 'files' as const, id: `quick-file-${file.id}`, file }));
  return [...commands, ...sessions, ...documents];
});
type Result = (typeof matches.value)[number];
const { active: selected, visible, keyboard, reset, showMore } = useQuickSwitchList(query, matches, activate);
const selectedRow = computed(() => visible.value[selected.value]);
// A slower session response can insert rows above a file already selected.
watch(matches, (next, previous) => {
  const prior = previous[selected.value];
  if (!prior || prior.kind === 'commands') return;
  const index = next.findIndex((item) => item.id === prior.id);
  if (index >= 0) selected.value = index;
});
const reading = computed(
  () =>
    !commandInput.value &&
    ((sessionsOpen.value && conversations.loading.value) || (filesOpen.value && files.loading.value)),
);
function switchScope(next: PaletteScope) {
  if (busy.value) return;
  scope.value = next;
  reset();
  error.value = '';
  input.value?.focus({ preventScroll: true });
}
watch(() => props.initialScope, switchScope);
function activate(item: Result) {
  if (busy.value) return;
  if (item.kind === 'commands') {
    choose(item.index);
  } else if (item.kind === 'sessions') {
    navigated.value = router.currentRoute.value.params.id !== item.row.id;
    emit('close');
    void router.push({ name: 'chat', params: { id: item.row.id } });
  } else if (owner.value && chat.sessionId.value === owner.value) {
    navigated.value = true;
    emit('file', files.choose(item.file));
    emit('close');
  }
}
function submit() {
  const item = selectedRow.value;
  if (item && item.kind !== 'commands') return activate(item);
  if (!searchingCommands.value) return;
  if (completingSkill.value) return insertSkill();
  if (item?.kind === 'commands' && !/\s/.test(normalized.value)) {
    const name = item.choice.value.trim();
    if (name !== parsed.value.name && ['clear', 'compact', 'archive', 'export'].includes(name))
      return complete(item.index);
    if (item.choice.value.endsWith(' ') && name !== 'btw') return complete(item.index);
    query.value = name;
  }
  void execute();
}
const catalogError = computed(() => catalog.error.value || catalog.groups.value.find((group) => group.error)?.error);
const showCatalogFeedback = computed(
  () => searchingCommands.value && canConfigureModel.value && ['model', 'effort'].includes(parsed.value.name),
);
watch(query, () => {
  selected.value = 0;
  error.value = '';
});
function complete(index = selected.value) {
  const choice = shown.value[index];
  if (choice) query.value = choice.value;
  input.value?.focus();
}
async function insertSkill(index = selected.value) {
  const choice = shown.value[index];
  if (!choice || !('dir' in choice) || typeof choice.dir !== 'string' || !props.skills?.enabled || skillsLoading.value)
    return;
  returningToComposer.value = true;
  await nextTick();
  if (!mounted || !completingSkill.value || shown.value[index] !== choice) return;
  emit('close');
  emit('skill', { name: choice.label, dir: choice.dir });
}
function choose(index: number) {
  if (completingSkill.value) return insertSkill(index);
  complete(index);
  if (
    query.value === 'queue' ||
    isPanelCommand(query.value) ||
    navigationRoutes[query.value] ||
    ['status', 'usage', 'notification'].includes(query.value)
  )
    void execute();
}
async function execute() {
  if (busy.value) return;
  const { name, args, question } = parsed.value;
  if (shown.value.length === 1 && shown.value[0]?.value === 'queue' && name !== 'queue') {
    query.value = 'queue';
    return execute();
  }
  if (
    props.sessionId &&
    !args.length &&
    !isPanelCommand(name) &&
    shown.value.length === 1 &&
    isPanelCommand(shown.value[0]!.value)
  ) {
    query.value = shown.value[0]!.value;
    return execute();
  }
  if (!commands.value.some((command) => command.value.trim() === name)) {
    if (shown.value.length) complete();
    else error.value = tr('未知命令，请从补全列表选择。', 'Unknown command. Select a completion.');
    return;
  }
  if (['model', 'effort', 'rename'].includes(name) && !args.length) {
    if (name !== 'rename' && /\s$/.test(query.value) && shown.value.length) complete();
    else query.value = name + ' ';
    return;
  }
  const owner = props.sessionId;
  error.value = '';
  try {
    if (name === 'status' || name === 'usage' || name === 'notification') {
      if (args.length) throw new Error(tr(`${name} 不接受参数。`, `${name} does not accept arguments.`));
      busy.value = true;
      if (name === 'notification') {
        emit('close');
        openNotifications();
      } else if (isMobile.value) {
        const failure = await router.push('/account');
        if (!failure && mounted) emit('close');
      } else {
        accountDialogOpen.value = true;
        emit('close');
      }
      return;
    }
    const destination = navigationRoutes[name];
    if (destination) {
      if (args.length) throw new Error(tr(`${name} 不接受参数。`, `${name} does not accept arguments.`));
      busy.value = true;
      const failure = await router.push(destination);
      if (mounted && (!failure || isNavigationFailure(failure, NavigationFailureType.duplicated))) emit('close');
      return;
    }
    if (name === 'model' || name === 'effort') {
      if (catalog.pending.value)
        throw new Error(tr('正在获取可用模型，请稍候。', 'Loading available models. Please wait.'));
      if (catalogError.value)
        throw new Error(
          tr('模型目录未完整加载，请重试后再选择。', 'The model catalog is incomplete. Retry before selecting.'),
        );
      if (args.length > (name === 'model' ? 2 : 1))
        throw new Error(
          tr(
            '参数过多。用法：model <模型> [思考强度] 或 effort <强度>。',
            'Too many arguments. Use model <model> [effort] or effort <level>.',
          ),
        );
      busy.value = true;
      const current = owner ? await api.sessionGet(owner) : props.modelSelection!;
      const matches =
        name === 'model'
          ? resolveCommandModel(args[0]!, models.value)
          : models.value.filter((item) => item.provider.id === current.provider && item.model.id === current.model);
      if (matches.length !== 1)
        throw new Error(
          matches.length > 1
            ? tr(
                '模型名称有歧义，请使用 provider/模型，或从补全列表选择。',
                'Ambiguous model. Use provider/model or select a completion.',
              )
            : tr(
                '可用列表中没有这个模型，请从补全列表选择。',
                'Model not found. Select an available model from completions.',
              ),
        );
      const choice = matches[0]!;
      const effort = name === 'effort' ? args[0] : args[1];
      if (effort && !validateCommandEffort(effort, choice))
        throw new Error(
          tr(
            '此模型不支持这个思考强度，请从补全列表选择。',
            'This model does not support that effort. Select a completion.',
          ),
        );
      if (owner) {
        const snapshot = current as Awaited<ReturnType<typeof api.sessionGet>>;
        const next = await api.sessionUpdateModel(
          owner,
          {
            ...(name === 'model' ? { provider: choice.provider.id, model: choice.model.id } : {}),
            ...(effort ? { reasoning_effort: effort } : {}),
          },
          snapshot.revision,
          { snapshot, choice: verifiedChoice(choice.provider.id, choice.model.id) },
        );
        if (chat.sessionId.value === owner) {
          chat.adoptSnapshot(owner, next);
          if (name === 'model') await chat.reloadCapabilities(verifiedChoice(next.provider, next.model)?.provider);
        }
        toast(tr('已更新会话模型设置', 'Session model settings updated'));
      } else {
        emit(
          'selectModel',
          name === 'model'
            ? { provider: choice.provider.id, model: choice.model.id, ...(effort ? { reasoning_effort: effort } : {}) }
            : { ...props.modelSelection!, reasoning_effort: effort },
        );
        toast(tr('已更新模型设置', 'Model settings updated'));
      }

      if (mounted) emit('close');
      return;
    }
    if (!owner) return;
    if (isPanelCommand(name)) {
      if (args.length) throw new Error(tr('此命令不接受参数。', 'This command does not accept arguments.'));
      emit('close');
      emit('navigate', name);
      return;
    }
    if (name === 'queue') {
      if (args.length) throw new Error(tr('此命令不接受参数。', 'This command does not accept arguments.'));
      chat.setDraftInputMode(owner, 'queue');
      returningToComposer.value = true;
      await nextTick();
      if (mounted) emit('queue');
      return;
    }
    if (name === 'export' || name === 'archive') {
      if (args.length) throw new Error(tr('此命令不接受参数。', 'This command does not accept arguments.'));
      const item = chat.snapshot.value;
      emit('close');
      sessionPackageActions[name]([item?.id === owner ? item : { id: owner }]);
      return;
    }
    if (name === 'btw') {
      if (question && !askBtw(owner, question))
        throw new Error(
          tr('临时对话正在回答，请先等待或停止回答。', 'Side Question is answering. Wait or stop the response first.'),
        );
      btwSession(owner);
      emit('btw');
      emit('close');
      return;
    }
    if (name === 'rename') {
      busy.value = true;
      const next = await sessions.rename(owner, question);
      if (chat.sessionId.value === owner) chat.adoptSnapshot(owner, next);
      toast(tr('会话已重命名', 'Session renamed'));
      if (mounted) emit('close');
      return;
    }
    if (name === 'clear' || name === 'compact') {
      if (args.length) throw new Error(tr('此命令不接受参数。', 'This command does not accept arguments.'));
      busy.value = true;
      if (name === 'clear') {
        await api.sessionClearContext(owner);
        if (chat.sessionId.value === owner) await chat.reload();
        toast(tr('上下文已清空，历史记录仍然保留', 'Context cleared. History is kept.'));
      } else await api.sessionCompact(owner);
    }
    if (mounted) emit('close');
  } catch (cause) {
    error.value = describeError(cause).message;
  } finally {
    busy.value = false;
  }
}
function keydown(event: KeyboardEvent) {
  if (event.isComposing || event.keyCode === 229) return;
  if (
    event.key === 'Backspace' &&
    query.value === '' &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey &&
    !event.shiftKey
  ) {
    event.preventDefault();
    event.stopPropagation();
    panel.value?.close();
    return;
  }
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    keyboard(event);
  } else if (event.key === 'Tab') {
    event.preventDefault();
    if (!event.shiftKey && selectedRow.value?.kind === 'commands' && query.value.trim())
      complete(selectedRow.value.index);
    else {
      const items = sections.value;
      const index = items.findIndex((item) => item.id === scope.value);
      switchScope(items[(index + (event.shiftKey ? -1 : 1) + items.length) % items.length]!.id);
    }
  } else if (event.key === 'Enter') {
    event.preventDefault();
    submit();
  }
}
</script>
<template>
  <Modal
    ref="panel"
    :open="true"
    compact
    body-scroll="content"
    :layer="150"
    :gesture-target="
      initialScope === 'sessions'
        ? 'quickSwitchSessions'
        : initialScope === 'files'
          ? 'quickSwitchFiles'
          : 'commandPalette'
    "
    :content-class="
      'session-commands launcher ' +
      (scope === 'sessions' ? 'session-quick-switch' : scope === 'files' ? 'library-quick-switch' : '')
    "
    :dismissable="!busy"
    :restore-focus="!returningToComposer && !navigated"
    :title="tr('快捷面板', 'Quick palette')"
    @close="emit('close')"
  >
    <template #compact-heading>
      <div class="quick-search launcher-search">
        <Icon name="search" />
        <input
          ref="input"
          v-model="query"
          data-initial-focus
          role="combobox"
          aria-autocomplete="list"
          :aria-expanded="!!visible.length"
          aria-controls="session-command-options"
          :aria-activedescendant="selectedRow?.id"
          :aria-label="placeholder"
          :placeholder="placeholder"
          :disabled="busy"
          autocomplete="off"
          spellcheck="false"
          @keydown="keydown"
        />
        <button
          type="button"
          class="launcher-close"
          :aria-label="tr('关闭', 'Close')"
          :disabled="busy"
          @click="panel?.close()"
        >
          <Icon name="x" />
        </button>
      </div>
      <div class="palette-scopes" role="group" :aria-label="tr('搜索范围', 'Search scope')">
        <button
          v-for="section in sections"
          :key="section.id"
          type="button"
          :data-scope="section.id"
          :disabled="busy"
          :aria-pressed="section.id === scope"
          @mousedown.prevent
          @click="switchScope(section.id)"
        >
          {{ section.label }}
        </button>
      </div>
    </template>
    <div
      id="session-command-options"
      ref="results"
      class="command-options quick-results launcher-results modal-scroll-region"
      role="listbox"
      :aria-label="placeholder"
      :aria-busy="reading"
    >
      <button
        v-for="(item, index) in visible"
        :id="item.id"
        :key="item.id"
        type="button"
        role="option"
        tabindex="-1"
        :aria-selected="selected === index"
        :data-kind="item.kind"
        class="launcher-row"
        :class="{ active: selected === index, 'quick-result': item.kind !== 'commands' }"
        :disabled="busy"
        @pointermove="!busy && $event.pointerType === 'mouse' && (selected = index)"
        @mousedown.prevent
        @click="activate(item)"
      >
        <template v-if="item.kind === 'commands'">
          <Icon
            class="command-kind"
            :name="commandIcons[item.choice.value.trim().split(' ')[0]!] ?? 'command-palette'"
            :size="15"
          />
          <span class="completion-name" :title="item.choice.label"
            ><MatchText :text="item.choice.label" :query="matching" :prefix="!completingModel && !completingSkill"
          /></span>
          <small :title="item.choice.hint"
            ><MatchText :text="item.choice.hint" :query="completingModel || completingSkill ? matching : ''"
          /></small>
        </template>
        <template v-else-if="item.kind === 'sessions'">
          <span
            class="quick-kind"
            :class="conversations.workState(item.row)"
            role="img"
            :aria-label="conversations.workLabel(item.row)"
            :title="conversations.workLabel(item.row)"
          >
            <Icon
              :name="conversations.workIcons[conversations.workState(item.row)]"
              :class="{ spin: ['running', 'compacting'].includes(conversations.workState(item.row)) }"
              :size="15"
            />
          </span>
          <strong class="completion-name"
            ><MatchText :text="item.row.name || item.row.id.slice(0, 8)" :query="query"
          /></strong>
          <small v-if="item.row.parent_id" class="quick-path"
            >{{ tr('子代理', 'Subagent') }} · {{ conversations.parentLabel(item.row) }}</small
          >
          <small v-else-if="conversations.folderPath(item.row)" class="quick-path">{{
            conversations.folderPath(item.row)
          }}</small>
        </template>
        <template v-else>
          <FileTypeIcon :name="item.file.name" :mime="item.file.blob.mime_type" :size="15" />
          <strong class="completion-name"><MatchText :text="item.file.name" :query="query" /></strong>
          <Icon v-if="item.file.blob.pinned" name="pin" :size="12" />
          <small v-if="item.file.temporary">{{ tr('临时', 'Temp') }}</small>
          <small
            v-if="item.file.folderLabel"
            class="quick-path"
            :title="item.file.blob.local_path || item.file.folderLabel"
            >{{ item.file.folderLabel }}</small
          >
          <small
            v-if="item.file.blob.byte_count > 0 && item.file.blob.mime_type !== 'application/vnd.wish.website'"
            class="quick-size"
            >{{ fmtBytes(item.file.blob.byte_count) }}</small
          >
        </template>
        <span class="launcher-key" aria-hidden="true">{{
          item.kind === 'commands' && !completingSkill ? '⇥' : '↵'
        }}</span>
      </button>
      <button v-if="matches.length > visible.length" class="quick-more" @click="showMore">
        {{ tr('显示更多', 'Show more') }}
      </button>
    </div>
    <p v-if="!visible.length && !commandInput && !showCatalogFeedback && !error" class="quick-empty" role="status">
      {{ reading ? tr('正在加载…', 'Loading…') : tr('没有匹配项', 'No matches') }}
    </p>
    <button v-if="sessionsOpen && conversations.failed.value" class="quick-retry" @click="conversations.load(false)">
      {{ tr('会话加载失败，重试', 'Retry loading sessions') }}
    </button>
    <button v-if="filesOpen && files.failed.value" class="quick-retry" @click="files.load">
      {{ tr('文件加载失败，重试', 'Retry loading files') }}
    </button>
    <p v-if="searchingCommands && argumentHint" class="command-argument-hint">{{ argumentHint }}</p>
    <p v-if="showCatalogFeedback && !shown.length && !catalog.pending.value && !catalogError" class="command-feedback">
      {{ tr('没有匹配项', 'No matches') }}
    </p>
    <p v-if="error" class="command-feedback error" role="alert">{{ error }}</p>
    <p v-if="completingSkill && skillsError" class="command-feedback error" role="alert">
      {{ skillsError }} <button class="btn ghost" @click="skillRetry++">{{ tr('重试', 'Retry') }}</button>
    </p>
    <p v-if="showCatalogFeedback && catalogError" class="command-feedback error" role="alert">
      {{ tr('无法完整获取模型目录', 'Could not load the complete model catalog') }}
      <button class="btn ghost" @click="catalog.reload">{{ tr('重试', 'Retry') }}</button>
    </p>
    <div
      v-if="busy || (showCatalogFeedback && catalog.pending.value) || (searchingCommands && query.trim())"
      class="palette-actions"
    >
      <span v-if="busy || (showCatalogFeedback && catalog.pending.value)" role="status">{{
        busy ? tr('执行中…', 'Working…') : tr('正在获取可用模型…', 'Loading models…')
      }}</span>
      <button
        v-if="commandInput || selectedRow?.kind === 'commands'"
        type="button"
        class="btn ghost sm"
        :disabled="busy || (completingSkill && !shown.length)"
        @click="submit"
      >
        {{ completingSkill ? tr('插入', 'Insert') : tr('执行', 'Run') }} ↵
      </button>
    </div>
  </Modal>
</template>
<style scoped>
.command-options:empty {
  display: none;
}
.command-kind {
  color: var(--fg-subtle);
}
.launcher-row[aria-selected='true'] .command-kind {
  color: var(--accent);
}
.completion-name {
  flex: 1;
  font-weight: 500;
}
.command-argument-hint {
  margin: 0;
  padding: 6px 14px;
  font-size: 11px;
  color: var(--fg-muted);
}
.command-options .completion-name,
.command-options small {
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.command-options small {
  color: var(--fg-subtle);
  text-align: end;
  font-size: 12px;
  max-width: 48%;
}
.palette-scopes {
  display: flex;
  gap: 4px;
  padding: 5px 10px;
  border-bottom: 1px solid var(--line);
}
.palette-scopes button,
.quick-retry,
.quick-more {
  cursor: pointer;
  border: 0;
  background: transparent;
  color: var(--fg-muted);
  padding: 4px 10px;
  font: 500 12px/1.45 var(--font);
  border-radius: 6px;
}
.palette-scopes button[aria-pressed='true'] {
  background: var(--bg-active);
  color: var(--fg);
}
.quick-kind {
  display: inline-flex;
  color: var(--fg-subtle);
}
.quick-kind.running,
.quick-retry {
  color: var(--accent);
}
.quick-kind.compacting {
  color: var(--ok);
}
.quick-kind.queued,
.quick-kind.waiting {
  color: var(--warn);
}
.quick-kind.error {
  color: var(--err);
}
.quick-empty {
  margin: 0;
  padding: 18px;
  color: var(--fg-muted);
  text-align: center;
  font-size: 13px;
}
.quick-more {
  width: 100%;
}
.launcher-row[data-kind='commands'] + .launcher-row:not([data-kind='commands']),
.launcher-row[data-kind='sessions'] + .launcher-row[data-kind='files'] {
  margin-top: 6px;
}
.palette-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  padding: 3px 8px;
  font-size: 12px;
  color: var(--fg-muted);
}
.palette-actions:empty {
  display: none;
}
@media (pointer: coarse) {
  .palette-scopes button {
    min-height: 32px;
  }
}
@media (max-width: 420px) {
  .quick-size {
    display: none;
  }
}
.command-feedback {
  padding: 6px 14px;
  margin: 0;
  font-size: 13px;
}
.error {
  color: var(--err);
}
@media (forced-colors: active) {
  [aria-selected='true'] {
    outline: 1px solid Highlight;
    outline-offset: -1px;
  }
}
</style>
