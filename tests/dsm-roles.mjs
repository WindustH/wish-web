// Stable responsibility assignments for the two historically coarse areas.
// Baseline and final use the same map; installing/moving a file does not define a role.
const core = {
  'product-defaults': 'config',
  'editable-config': 'configTypes configEdits configMerge',
  'session-execution-options': 'sessionExecutionTypes',
  'http-transport': 'api/client api/sse api/foregroundReads api/pairing',
  'provider-api': 'api/providers',
  'api-endpoints': 'api/endpoints api/tasks api/browser api/terminal',
  'endpoint-shapes': 'api/types',
  'response-projections': 'api/projections api/historyContext api/userContent api/failures',
  'connection-identity': 'connectionScope',
  'connection-lifecycle': 'connection connectionAccounts',
  locale: 'i18n/index i18n/en i18n/zh i18n/tr',
  'error-presentation': 'errors i18n/errorMessages i18n/mcpReadMessages upstreamRetry',
  'cache-and-scoped-prefs':
    'util/responseCache util/cachedResource util/previewCache util/boundedCache util/workspaceState state/folderListCache',
  'async-control': 'util/abortScope util/mapConcurrent util/cooldown util/keyedRefresh',
  'primitive-helpers':
    'util/fmt util/folderPaths util/imageLoad util/uniqueId util/peerColor util/legacyBuiltins',
  'session-naming-policy': 'state/sessionNaming',
  'session-index': 'state/sessionsSlice state/subagents state/sessionListTypes',
  'run-attention': 'state/runAttention',
  'optimistic-reconciliation': 'state/optimisticRows',
  'chat-state':
    'state/chatSlice state/chatDeliveries state/chatHistory state/chatStream state/mergeHistory state/pendingMessages state/reconciliation',
  'live-sync': 'bus questionWatch state/syncSlice',
  preferences: 'shortcuts gestures state/gesturesSlice state/prefsSlice state/shortcutsSlice theme/index',
  'file-and-message-input':
    'attachmentDigest attachmentDraftStorage attachmentPlaceholders skillMentions attachments blobMentions pastedText replyReferences imageFormat',
  'generation-policy': 'imageGeneration generationPresets',
  'provider-policy': 'provider-catalog provider-presets providerReadiness secretRef',
  instructions: 'instructions',
  usage: 'state/statsSlice usage/normalize usage/types usage/windows',
};
const sessions = {
  elicit: 'elicit/ElicitPane elicit/ElicitSource elicit/useElicit elicit/tree',
  workspace:
    'SessionsView ChatPane SessionSidePane SessionSideQuestion useSessionRequests useSessionSelection workspaceKeyboard sidebarCommands SessionBrowser useSessionBrowser',
  'session-tabs': 'CloseTabsDialog FileBreadcrumbBar SessionFileTab SessionLauncherTab SidebarTabSearch TabSearchField TabCloseNotice sidebarTabAnimations sidebarTabs useTabStrip useTabSwitcher',
  'sidebar-chrome': 'SessionSidebarTitle sidebarViews',
  'session-list':
    'SessionList SessionListRow SessionSelectionBar SessionListToggle SessionListAction FolderListRow FolderReleaseDialog MoveDialog NewFolderDialog RecentSessions recentsTransition listWidth SelectionStatus useListDrag useRecentsSheet useSessionMotion useTouchRangeSelection SessionListSkeleton recentSessionCache',
  'session-commands': 'SessionCommands sessionCommands SessionCommandPalette modelEfforts searchCommands StartChat StartSessionSettings',
  transcript:
    'ChatLog HistoryItem ThinkingViewport useChatScroll useConversationDocument useFreshRows rowEstimate useLiveMarkdown searchFocus useSearchLocate rowBlobMentions glide transcriptChat useReadingHandoff',
  'transcript-preview': 'ReadOnlyTranscript SessionTranscriptPreview',
  'session-status-and-attention': 'sessionWorkStatus useCompletionSeen',
  'conversation-activity':
    'ActivityDialogs activityDialogs eventPresentation ActivityRail askUser QueueDock QueueRowSummary fileChanges railLayout useRailProximity useRailSwipe WorkGlyph WorkStatus workActivity phaseIndicator RetryRunButton RetryStatus',
  library:
    'FileExplorer LibraryCleanupDialog libraryFiles LibraryFolderDialog libraryFolders LibraryFolderThumbnail LibraryLinkedFolder libraryQuickSwitch usePaletteFiles LibraryRenameDialog libraryTarget LibraryWebsiteDialog SessionBlobPreview SessionLibrary useLibraryBookmarks',
  'session-management':
    'ArchiveSessionsDialog BusyDeleteDialog busyDeletion DeleteSessionsDialog ExportSessionsDialog sessionActions sessionPackages subtreeDeletion TreeDeleteDialog PruneDialog',
  'tasks-and-terminal':
    'gpuTerminal SessionSubagents SessionTasks SessionTerminal useTaskPages taskViews terminalLifetime useBackgroundTaskCount',
  'session-info-and-config':
    'contextUsage GenerationInspector GenerationDetail generationText PanelListSearch panelDetail usePanelWindow InfoPane instructionPresentation ModelSettings ReasoningSettings reasoningLabels SessionSettingsPane useResolvedEffort SessionInstructionsEditor',
};
function invert(roles) {
  const result = new Map();
  for (const [role, files] of Object.entries(roles)) {
    for (const name of files.split(' ')) {
      if (result.has(name)) throw Error(`Duplicate DSM role assignment: ${name}`);
      result.set(name, role);
    }
  }
  return result;
}
const coreRoles = invert(core);
const sessionRoles = invert(sessions);

// Explicit coarse grouping used to show how the historical bucket introduced fake cycles.
export function bucket(file) {
  const [, layer, module, leaf] = file.split('/');
  if (!file.startsWith('src/')) return 'repo-metadata';
  if (!module) return 'app';
  if (layer === 'core') return `core/${leaf ? module : 'base'}`;
  if (['features', 'domain', 'extensions'].includes(layer)) return leaf ? `${layer}/${module}` : layer;
  return layer;
}

const corePrefix = 'src/core/';
const sessionPrefix = 'src/features/sessions/';
// These two source namespaces use the detailed role model. Static assets (including
// JSON), generated files outside them and other product areas are not inventoried here.
export function managedRole(file) {
  return (file.startsWith(corePrefix) || file.startsWith(sessionPrefix)) &&
    /\.(?:[cm]?[jt]s|[jt]sx|vue)$/.test(file);
}

export function responsibility(file) {
  const stem = file.replace(/\.[^.\/]+$/, '');
  if (managedRole(file)) {
    if (stem.startsWith(corePrefix)) return `core/${coreRoles.get(stem.slice(corePrefix.length)) ?? 'unassigned'}`;

    const local = stem.slice(sessionPrefix.length);
    // Every module under entries/ belongs to the dedicated transcript-entry renderer role.
    return 'sessions/' + (local.startsWith('entries/') ? 'transcript-entries' : (sessionRoles.get(local) ?? 'unassigned'));
  }
  // The extension type facade is a leaf of the shared type surface, not the
  // registry that composes manifests. Preserve their separate roles in both snapshots.
  if (stem === 'src/extensions/types') return 'extensions/shared';
  if (stem === 'src/extensions/registry' || stem === 'src/extensions/settings') return 'extensions/composition';
  if (stem.startsWith('src/ui/components/')) return 'ui/components';
  if (stem.startsWith('src/ui/composables/')) return 'ui/composables';
  if (stem.startsWith('src/ui/')) return 'ui/foundations';
  return bucket(file);
}
