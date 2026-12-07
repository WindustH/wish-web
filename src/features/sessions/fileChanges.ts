// File cards are projections of durable tool results, never inferred from shell text.
import { fileEdits, diffCounts, parseDiff, type FileEdit } from './entries/processDetails.ts';
import { cfg } from '../../core/config.ts';
export interface FileChange {
  path: string;
  edits: FileEdit[];
  added: number;
  removed: number;
}
const counts = new WeakMap<FileEdit, { diff: FileEdit['diff']; added: number; removed: number }>();
function* changedEdits(chip: any) {
  for (const step of chip.steps ?? [])
    for (const edit of fileEdits(step)) if (edit.path && edit.changed !== false) yield edit;
}
export function changedFiles(chip: any): FileChange[] {
  const files = new Map<string, FileChange>();
  for (const edit of changedEdits(chip)) {
    const file = files.get(edit.path) ?? { path: edit.path, edits: [] as FileEdit[], added: 0, removed: 0 };
    let summary = counts.get(edit);
    if (!summary || summary.diff !== edit.diff) {
      summary = { diff: edit.diff, ...diffCounts(parseDiff(edit.diff ?? '')) };
      counts.set(edit, summary);
    }
    file.edits.push(edit);
    file.added += summary.added;
    file.removed += summary.removed;
    files.set(edit.path, file);
  }
  return [...files.values()];
}
function rowChips(row: any): any[] {
  return row.type === 'process'
    ? [row]
    : row.type === 'chips'
      ? row.chips
      : row.type === 'image_album' || row.type === 'image_strip'
        ? row.items.flatMap((item: any) => item.before ?? [])
        : (row.before ?? []);
}
export function rowFileChanges(row: any) {
  return rowChips(row)
    .map((chip: any) => ({ chipKey: chip.key as string, files: changedFiles(chip) }))
    .filter((group: { files: FileChange[] }) => group.files.length);
}
export const stackedFiles = (files: readonly FileChange[]) => files.length > cfg.history.fileCardLimit;
export function fileCardsHeight(row: any): number {
  return rowChips(row).reduce((height, chip) => {
    const paths = new Set<string>();
    for (const edit of changedEdits(chip)) paths.add(edit.path);
    return height + (paths.size ? (paths.size > cfg.history.fileCardLimit ? 96 : paths.size * 76) + 12 : 0);
  }, 0);
}
