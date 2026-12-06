import { shallowRef } from 'vue';

// Inline messages and unsent attachments can be viewed without uploading a file.
// Keep the original independent of the thumbnail and its component lifetime.
export const IMAGE_VIEWER_LAYER = 200;
export const sidebarImage = shallowRef<{
  src: string;
  name: string;
  mime?: string;
  sourceKey?: string;
  dimensions?: readonly number[];
} | null>(null);
let ownedUrl: string | undefined;

export function showSidebarImage(src: string, name = '', bytes?: Blob, dimensions?: readonly number[]) {
  if (!src && !bytes) return;
  closeSidebarImage();
  if (bytes) ownedUrl = URL.createObjectURL(bytes);
  sidebarImage.value = { src: ownedUrl ?? src, name, mime: bytes?.type, sourceKey: src || ownedUrl, dimensions };
}

export function closeSidebarImage() {
  sidebarImage.value = null;
  if (ownedUrl) URL.revokeObjectURL(ownedUrl);
  ownedUrl = undefined;
}
