import { inject, type InjectionKey } from 'vue';
import type { FileMention } from '../../core/blobMentions.ts';

export const fileMentionKey: InjectionKey<
  undefined | ((file: FileMention, view?: 'image', source?: 'library') => Promise<void>)
> = Symbol('open file mention');
export const useFileMention = () => inject(fileMentionKey, undefined);
