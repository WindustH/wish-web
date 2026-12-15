import type { RouteLocationNormalized, Router } from 'vue-router';
import { isIosDevice } from '../../platform/native.ts';

// WebKit has already animated a history traversal. Only a pop updates the
// underlying history location *before* the router runs its navigation guards.
const traversals = new WeakSet<RouteLocationNormalized>();
export function markIosTraversal(router: Router, to: RouteLocationNormalized, from: RouteLocationNormalized) {
  if (isIosDevice() && from.matched.length && router.options.history.location === to.fullPath) traversals.add(to);
}
export const isIosTraversal = (to: RouteLocationNormalized) => traversals.has(to);

// A header return must consume the same visit as a swipe, not replace the
// child with a second copy of its parent. Deep links may have no such visit.
export async function returnToPage(router: Router, target: string) {
  if (isIosDevice() && router.options.history.state.back === target) router.back();
  else await router.replace(target);
}
