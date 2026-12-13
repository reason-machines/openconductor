// parity:chat.tabs Cmd+W (nav.closeTab) and Cmd+Shift+T (nav.reopenTab).
// Conductor 0.87.6 (REA-read on Sven's Mac: index-BGEQ8YjU.js store,
// `pushClosedTab` / `popClosedTab` / `recordViewedSession`; renderApp
// workspace view `oi("nav.closeTab", …)` @ byte 7,447,157) keeps, per
// workspace, the last 10 closed tabs newest first (`QOt` = 10) and the last 20
// chats shown (`JOt` = 20). Closing a chat or file tab pushes it; closing the
// PR tab does not. ⌘⇧T pops the newest and opens it again. Closing the chat on
// screen shows the most recently viewed chat still open, else the last one.

import type { ReviewTab } from "../diff/ReviewButton.tsx";

/** Conductor's `QOt`. */
export const CLOSED_TAB_LIMIT = 20;
/** Conductor's `JOt`. */
export const VIEW_HISTORY_LIMIT = 20;

/** A tab ⌘⇧T can bring back: a chat tab, or the "All changes" tab (Conductor's file tab). */
export type ClosedTab = { kind: "chat"; tab: ReviewTab; index: number } | { kind: "diff"; index: number };

const closed = new Map<string, ClosedTab[]>();
const viewed = new Map<string, string[]>();
const reopenListeners = new Set<() => void>();

/** The palette requests restoration through the active workspace view. */
export function onReopenClosedTabRequest(listener: () => void): () => void {
  reopenListeners.add(listener);
  return () => reopenListeners.delete(listener);
}
export function requestReopenClosedTab(): void {
  for (const listener of [...reopenListeners]) listener();
}

/** Remember a closed tab of `workspaceId`, newest first, keeping at most 20. */
export function pushClosedTab(workspaceId: string, tab: ClosedTab): void {
  const prior = closed.get(workspaceId) ?? [];
  const identity = tab.kind === "chat" ? tab.tab.chatId : "diff";
  const next = prior.filter((entry) => (entry.kind === "chat" ? entry.tab.chatId : "diff") !== identity);
  closed.set(workspaceId, [tab, ...next].slice(0, CLOSED_TAB_LIMIT));
}

/** Remove an entry when its target is opened by another route. */
export function forgetClosedChat(workspaceId: string, chatId: string): void {
  closed.set(workspaceId, (closed.get(workspaceId) ?? []).filter((tab) => tab.kind !== "chat" || tab.tab.chatId !== chatId));
}

/** Take the newest closed tab of `workspaceId`, if any. */
export function popClosedTab(workspaceId: string, canRestore: (tab: ClosedTab) => boolean = () => true): ClosedTab | undefined {
  const history = closed.get(workspaceId) ?? [];
  while (history.length) {
    const tab = history.shift()!;
    if (canRestore(tab)) {
      closed.set(workspaceId, history);
      return tab;
    }
  }
  closed.set(workspaceId, []);
  return undefined;
}

/** Insert at the prior strip position, clamped to the current strip bounds. */
export function insertAtIndex<T>(items: readonly T[], item: T, index: number): T[] {
  const next = [...items];
  next.splice(Math.max(0, Math.min(index, next.length)), 0, item);
  return next;
}

/** Note that chat `chatId` of `workspaceId` is on screen. */
export function recordViewedChat(workspaceId: string, chatId: string): void {
  const h = viewed.get(workspaceId) ?? [];
  if (h[0] === chatId) return;
  viewed.set(workspaceId, [chatId, ...h.filter((c) => c !== chatId)].slice(0, VIEW_HISTORY_LIMIT));
}

/**
 * The chat to show after closing `closing`, which is on screen: the most
 * recently viewed chat still open, else the last open one (`open` in strip
 * order, `closing` already removed or not).
 */
export function chatAfterClose(workspaceId: string, closing: string, open: readonly string[]): string | undefined {
  const rest = open.filter((c) => c !== closing);
  return (viewed.get(workspaceId) ?? []).find((c) => c !== closing && rest.includes(c)) ?? rest[rest.length - 1];
}

/** Test hook: forget every workspace's history. */
export function resetClosedTabs(): void {
  closed.clear();
  viewed.clear();
}
