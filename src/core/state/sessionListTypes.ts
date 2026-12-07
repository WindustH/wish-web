import type { FolderView, Placement } from '../api/types.ts';
import type { SessionView } from '../api/projections.ts';

// One list row: the list-facing fields of a session snapshot or a folder, with where it
// is. A hydrated row may be a display-only projection, not a full session snapshot.
export type SessionRow = { kind: 'session' } & Placement &
  Pick<
    SessionView,
    | 'id'
    | 'name'
    | 'phase'
    | 'updated_at'
    | 'revision'
    | 'metadata'
    | 'children'
    | 'last_run'
    | 'unseen_completion'
    | 'parent_id'
    | 'parent_name'
  > &
  Partial<Pick<SessionView, 'pending_questions' | 'background_tools'>>;
export type FolderRow = { kind: 'folder'; pending?: boolean } & FolderView;
export type ListRow = SessionRow | FolderRow;
/** Only folders and root sessions have independent list placement. */
export const canArrangeRow = (row: ListRow) => (row.kind === 'folder' ? !row.pending : !row.parent_id);
