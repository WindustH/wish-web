interface Folder {
  id: string;
  name: string;
  parent: string | null;
}

export function folderPathLabels(folders: readonly Folder[]): Map<string, string> {
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  const labels = new Map<string, string>();
  for (const folder of folders) {
    const parts: string[] = [];
    const seen = new Set<string>();
    let ancestor: Folder | undefined = folder;
    while (ancestor && !seen.has(ancestor.id)) {
      seen.add(ancestor.id);
      parts.push(ancestor.name);
      ancestor = ancestor.parent ? byId.get(ancestor.parent) : undefined;
    }
    labels.set(folder.id, parts.reverse().join(' / '));
  }
  return labels;
}
