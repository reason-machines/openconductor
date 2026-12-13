// Adapt the shell's AppState to palette data, and order workspaces the way
// the sidebar shows them (Cmd+1..9 and Cmd+Alt+Up/Down follow this order).

import { readyToMerge } from "../state/rowStatus.ts";
import type { AppState, Workspace } from "../state/types.ts";
import type { ActionEntry, PaletteData, SettingEntry, WorkspaceEntry } from "./search/model.ts";
import { supportsFileOpen, type OpenInApp, type openInApp } from "../features/openIn/apps.ts";
import type { SearchItem } from "../settings/searchIndex.ts";
import { labelTargetBranch, workspaceLabel } from "../components/sidebarLabel.ts";
import { lastActiveAt as activityAt } from "../home/allWorkspaces.ts";
import { isWorkspaceUnread } from "../state/chatUnread.ts";
import { VIEW_ARCHIVED_LABEL, type ArchivedWorkspace } from "../workspace/archivedList.ts";

/** Handled inside the palette: it switches tabs instead of closing. */
export const VIEW_ARCHIVED_ACTION = "view-archived-workspaces";
import { sidebarEntries } from "../state/sidebarOrder.ts";
import { nextUnreadChat } from "../state/nextUnread.ts";
import { GIT_PANEL_ACTIONS, gitPanelWorkspace } from "./gitPanelActions.ts";

export interface WorkspaceRef {
  repoId: string;
  workspace: Workspace;
}

export interface WorkspaceOpenInOwner {
  readonly repoId: string;
  readonly workspaceId: string;
  readonly workspacePath: string;
}

export type WorkspaceOpenInTarget = WorkspaceOpenInOwner & (
  | { readonly kind: "workspace" }
  | { readonly kind: "file"; readonly relativePath: string }
);

export type OpenInTargetPublisher = (target: WorkspaceOpenInTarget) => () => void;

export interface OpenInRequest {
  path: string;
  fileContext?: Parameters<typeof openInApp>[2];
}

export function paletteOpenInRequest(
  appId: string,
  owner: WorkspaceOpenInOwner,
  target: WorkspaceOpenInTarget | null | undefined,
): OpenInRequest {
  const fallback = { path: owner.workspacePath };
  if (!target || target.kind !== "file" || !supportsFileOpen(appId)
    || target.repoId !== owner.repoId || target.workspaceId !== owner.workspaceId
    || target.workspacePath !== owner.workspacePath) return fallback;
  const parts = target.relativePath.split("/");
  if (parts.some((part) => part === "" || part === "." || part === ".." || part.includes("\0"))) return fallback;
  const path = `${owner.workspacePath.replace(/\/+$/, "")}/${target.relativePath}`;
  return appId === "vscode" || appId === "finder"
    ? { path, fileContext: { workspacePath: owner.workspacePath } }
    : { path };
}

/** Workspaces in sidebar order: Pinned, then each repo's group, newest first (src/state/sidebarOrder.ts). */
export function sidebarOrder(state: AppState): WorkspaceRef[] {
  return sidebarEntries(state);
}

/** What Cmd+1..9 count: the rows on screen, so collapsed repos are skipped, as the row hints are. */
export function shortcutOrder(state: AppState, collapsedSections: ReadonlySet<string>): WorkspaceRef[] {
  return sidebarEntries(state, { visibleOnly: true, collapsedSections });
}

/** The workspace `delta` steps from the selected one, wrapping; first one if none is selected. */
export function stepWorkspace(state: AppState, delta: 1 | -1): WorkspaceRef | undefined {
  const order = sidebarOrder(state);
  if (order.length === 0) return undefined;
  const sel = state.selection;
  const i = sel.kind === "workspace" ? order.findIndex((w) => w.workspace.id === sel.workspaceId) : -1;
  if (i === -1) return order[delta === 1 ? 0 : order.length - 1];
  return order[(i + delta + order.length) % order.length];
}

/**
 * Conductor's command palette items (`m_a`, renderApp @10,909,900-10,918,150), in its order,
 * for a local user. Left out: Team and Routines (cloud organisations), Passport and
 * Check for updates (no OpenConductor counterpart yet), and Show notes (no notes field
 * in the current Workspace model).
 */
export const PALETTE_ACTIONS: readonly ActionEntry[] = [
  // Workspace actions: only while a workspace is open.
  { id: "quick-open", title: "File picker", group: "workspace-actions", bindingId: "nav.quickOpen", icon: "file", keywords: ["quick", "open", "file", "search", "find", "picker"] },
  { id: "search-in-files", title: "Search in files", group: "workspace-actions", bindingId: "nav.searchInFiles", icon: "search", keywords: ["search", "find", "grep", "files", "code", "text"] },
  // git panel actions (show-changes etc.) are injected here by workspacePaletteData.
  { id: "link-issue", title: "Link issue", group: "workspace-actions", bindingId: "chat.linkLinear", icon: "link", keywords: ["link", "issue", "linear"] },
  { id: "copy-url", title: "Copy URL", group: "workspace-actions", bindingId: "workspace.copyLink", icon: "link", keywords: ["copy", "url", "link", "share", "workspace"] },
  { id: "move-to-section", title: "Move to section", group: "workspace-actions", keywords: ["move", "to", "section", "organize", "workspace"] },
  { id: "create-pull-request", title: "Create PR", group: "workspace-actions", bindingId: "git.createPR", icon: "git-pull-request", keywords: ["create", "pull", "request", "pr", "github"] },
  { id: "open-pull-request", title: "Open pull request", group: "workspace-actions", bindingId: "git.openInGitHub", icon: "external-link", keywords: ["open", "pull", "request", "pr", "github", "linear"] },
  { id: "merge-pull-request", title: "Merge PR", group: "workspace-actions", bindingId: "git.mergePR", icon: "git-pull-request", keywords: ["merge", "pull", "request", "pr"] },
  { id: "ready-for-review", title: "Ready for review", group: "workspace-actions", icon: "git-pull-request", keywords: ["ready", "review", "draft", "pr", "pull", "request"] },
  { id: "fix-errors", title: "Fix errors", group: "workspace-actions", bindingId: "git.fixErrors", icon: "circle-alert", keywords: ["fix", "errors", "checks", "ci", "failing", "pr"] },
  { id: "archive-workspace", title: "Archive workspace", group: "workspace-actions", bindingId: "workspace.archive", icon: "archive", keywords: ["archive", "current", "workspace"] },
  // Actions.
  { id: "new-workspace", title: "Create workspace", group: "actions", bindingId: "workspace.create", icon: "plus", keywords: ["new", "workspace", "create", "create workspace"] },
  { id: "create-section", title: "Create section", group: "actions", icon: "plus", keywords: ["create", "new", "section", "sidebar"] },
  { id: "add-project", title: "Add project", group: "actions", bindingId: "nav.addRepository", icon: "folder-plus", keywords: ["add", "project", "repository", "repo", "open", "import"] },
  { id: "toggle-theme", title: "Toggle theme", group: "actions", bindingId: "toggleTheme", icon: "sun-moon", keywords: ["toggle", "theme", "dark", "light"] },
  { id: "toggle-left-sidebar", title: "Toggle left sidebar", group: "actions", bindingId: "view.toggleLeftSidebar", icon: "panel-left", keywords: ["toggle", "left", "sidebar", "panel"] },
  { id: "toggle-right-sidebar", title: "Toggle right sidebar", group: "actions", bindingId: "view.toggleRightSidebar", icon: "panel-right", keywords: ["toggle", "right", "sidebar", "panel"] },
  { id: "toggle-zen-mode", title: "Toggle zen mode", group: "actions", bindingId: "view.toggleZenMode", icon: "maximize", keywords: ["toggle", "zen", "mode", "focus", "distraction"] },
  { id: "send-feedback", title: "Send feedback", group: "actions", bindingId: "sendFeedback", icon: "message", keywords: ["send", "feedback", "report", "issue"] },
  { id: "submit-prompt", title: "Submit a prompt", group: "actions", icon: "message", keywords: ["submit", "prompt", "request", "feature", "idea"] },
  { id: "show-shortcuts", title: "Show keyboard shortcuts", group: "actions", bindingId: "openKeyboardShortcuts", icon: "keyboard", keywords: ["show", "keyboard", "shortcuts", "keys", "hotkeys"] },
  { id: "reopen-closed-tab", title: "Reopen closed tab", group: "actions", bindingId: "nav.reopenTab", icon: "keyboard", keywords: ["reopen", "restore", "closed", "tab"] },
  { id: "open-changelog", title: "Open changelog", group: "actions", icon: "book", keywords: ["open", "changelog", "change", "log", "release", "notes", "updates", "version"] },
  // Navigation. Go to next unread comes first, only while something is unread (renderApp @10,916,846).
  { id: "go-to-next-unread", title: "Go to next unread", group: "navigation", bindingId: "chat.nextAttention", icon: "chevron-right", keywords: ["go", "to", "next", "unread", "attention", "chat", "session"] },
  { id: "settings", title: "Settings", group: "navigation", hint: "⌘,", icon: "settings", keywords: ["settings", "preferences", "config"] },
  // Conductor's `V9t` ("Home", nav.home) opens the /all-workspaces list.
  { id: "go-home", title: "Home", group: "navigation", bindingId: "nav.home", icon: "home", keywords: ["home", "history", "all", "workspaces", "activity"] },
  // Conductor: opens the Workspaces tab with archived workspaces shown, only while a workspace is open.
  { id: VIEW_ARCHIVED_ACTION, title: VIEW_ARCHIVED_LABEL, group: "navigation", icon: "archive", keywords: ["archive", "archived", "workspaces", "view", "show"] },
  { id: "open-docs", title: "Open documentation", group: "navigation", icon: "book", keywords: ["docs", "documentation", "help", "guide"] },
];

/**
 * Settings pages and rows (Conductor's `yUi` and `xUi`) as palette entries; ids stay the search index's.
 * Pages follow Conductor's nav (`jWt`): the repository sections (Scripts, Actions, Misc) come
 * right after Environment, before Experimental and Advanced.
 */
export function paletteSettings(items: readonly SearchItem[]): SettingEntry[] {
  const isRepoPage = (i: SearchItem) => i.target.scope === "repo" && i.tabLabel === undefined;
  const repoPages = items.filter(isRepoPage);
  const rest = items.filter((i) => !isRepoPage(i));
  const at = rest.findIndex((i) => i.id === "environment") + 1;
  const ordered = at > 0 ? [...rest.slice(0, at), ...repoPages, ...rest.slice(at)] : [...rest, ...repoPages];
  return ordered.map((i) => ({ id: i.id, title: i.label, section: i.tabLabel, keywords: i.keywords, row: i.tabLabel !== undefined }));
}

/**
 * `recentIds` is most recent first; it also drives each workspace's recency.
 * `archived` are the archived workspaces from conductor.db; they list after
 * the active ones, newest first.
 */
export function paletteDataFromState(
  state: AppState,
  recentIds: readonly string[],
  archived: readonly ArchivedWorkspace[] = [],
  settings: readonly SettingEntry[] = [],
  openInApps: readonly Pick<OpenInApp, "id" | "name">[] = [],
  defaultOpenIn: string | null = null,
): PaletteData {
  const rank = new Map(recentIds.map((id, i) => [id, i]));
  const workspaces: WorkspaceEntry[] = state.repos.flatMap((r) =>
    r.workspaces.map((w) => {
      const r0 = rank.get(w.id);
      // Recently visited workspaces sort above the rest; others by creation time.
      const lastActiveAt = r0 === undefined ? w.createdAt : Number.MAX_SAFE_INTEGER - r0;
      return {
        id: w.id,
        name: w.name,
        branch: w.branch,
        repoName: r.name,
        lastActiveAt,
        updatedAt: w.updatedAt ?? w.createdAt,
        archived: w.status === "archived",
        number: w.number ?? null,
        label: displayName(w),
        activeAt: activityAt(w),
        unread: isWorkspaceUnread(w),
      };
    }),
  );
  const repoNames = new Map(state.repos.map((r) => [r.id, r.name]));
  for (const a of archived) {
    if (!repoNames.has(a.repoId)) continue;
    workspaces.push({
      id: a.id,
      name: a.name,
      branch: a.branch,
      repoName: repoNames.get(a.repoId) ?? "",
      lastActiveAt: a.createdAt - Number.MAX_SAFE_INTEGER / 2,
      updatedAt: a.workspace.updatedAt ?? a.createdAt,
      archived: true,
      number: a.workspace.number ?? null,
      label: displayName(a.workspace),
      activeAt: activityAt(a.workspace),
    });
  }
  const selection = state.selection;
  const activeWorkspaceId = selection.kind === "workspace" ? selection.workspaceId : null;
  const selectedWorkspace = selection.kind === "workspace"
    ? state.repos.find((repo) => repo.id === selection.repoId)?.workspaces.find((item) => item.id === selection.workspaceId)
    : undefined;
  const openInActions: ActionEntry[] = selectedWorkspace?.path && selectedWorkspace.status !== "archived"
    ? openInApps.map((app) => ({ id: `open-in-${app.id}`, title: app.name, group: "open-in", keywords: ["open", "in", "open in", app.name, app.id], bindingId: app.id === defaultOpenIn ? "workspace.openInApp" : undefined }))
    : [];
  return {
    workspaces,
    projects: state.repos.map((r) => ({ id: r.id, name: r.name })),
    actions: [...PALETTE_ACTIONS.filter((a) => {
      if (a.id === "quick-open" || a.id === "search-in-files") return gitPanelWorkspace(state) !== undefined;
      if (a.id === "archive-workspace") return selectedWorkspace?.status !== "archived" && state.archivedOpen?.workspace.id !== activeWorkspaceId;
      if (a.id === "go-to-next-unread") return nextUnreadChat(state, { skipSelected: false }) !== undefined;
      // Conductor gates both rows on the resolved workspace (`Xt &&`).
      if (a.id === VIEW_ARCHIVED_ACTION || a.id === "copy-url") {
        const sel = state.selection;
        if (sel.kind !== "workspace") return false;
        const workspace = state.repos.find((r) => r.id === sel.repoId)?.workspaces.find((w) => w.id === sel.workspaceId)
          ?? (state.archivedOpen?.workspace.id === sel.workspaceId ? state.archivedOpen.workspace : undefined);
        return workspace !== undefined;
      }
      if (a.id === "link-issue") {
        const sel = state.selection;
        if (sel.kind !== "workspace") return false;
        const workspace = state.repos.find((r) => r.id === sel.repoId)?.workspaces.find((w) => w.id === sel.workspaceId)
          ?? (state.archivedOpen?.workspace.id === sel.workspaceId ? state.archivedOpen.workspace : undefined);
        return workspace !== undefined;
      }
      if (a.id === "move-to-section") {
        const sel = state.selection;
        if (sel.kind !== "workspace") return false;
        const inRepos = state.repos.find((r) => r.id === sel.repoId)?.workspaces.find((w) => w.id === sel.workspaceId);
        const inArchived = state.archivedOpen?.workspace.id === sel.workspaceId && state.archivedOpen.repoId === sel.repoId
          ? state.archivedOpen.workspace : undefined;
        return (inRepos ?? inArchived) !== undefined;
      }
      // PR actions: gated on PR state from the selected workspace.
      if (a.id === "create-pull-request") {
        // Show when no PR exists and the workspace is active (simplification: Conductor also
        // checks for at least one ahead commit, which we do not track yet).
        const ws = gitPanelWorkspace(state);
        return ws !== undefined && !ws.pr?.number;
      }
      if (a.id === "open-pull-request") {
        return Boolean(selectedWorkspace?.pr?.url && !selectedWorkspace.pr.isMerged);
      }
      if (a.id === "merge-pull-request") {
        const pr = selectedWorkspace?.pr;
        if (!pr?.number || pr.isMerged || pr.inMergeQueue || pr.isDraft || pr.viewerCanMerge === false) return false;
        return readyToMerge(pr, pr.optionalChecksBlock ?? false);
      }
      if (a.id === "ready-for-review") {
        const pr = selectedWorkspace?.pr;
        return Boolean(pr?.number && !pr.isMerged && pr.isDraft && pr.viewerCanMerge !== false);
      }
      if (a.id === "fix-errors") {
        const ws = gitPanelWorkspace(state);
        if (!ws) return false;
        const pr = ws.pr;
        return Boolean(pr?.number && !pr.isMerged && pr.checks === "failing" && pr.failingChecks > 0);
      }
      return true;
    }), ...openInActions],
    settings,
    // Archived workspaces stay in Recent, as in Conductor; ids of deleted ones drop out here
    // but stay stored, so they still count toward the cap of 5 (recordViewedWorkspace never prunes).
    recentWorkspaceIds: recentIds.filter((id) => workspaces.some((w) => w.id === id)),
    activeWorkspaceId,
  };
}

/** Add context-only panel commands at the host boundary without changing the base list contract. */
export function workspacePaletteData(...args: Parameters<typeof paletteDataFromState>): PaletteData {
  const data = paletteDataFromState(...args);
  if (!gitPanelWorkspace(args[0])) return data;
  const panelActions = GIT_PANEL_ACTIONS.map(({ entry }) => entry);
  // Inject show-changes / show-uncommitted / show-all-files / show-checks immediately
  // before link-issue, matching Conductor's workspace-actions order (renderApp @10,864,460).
  return {
    ...data,
    actions: data.actions.flatMap((entry) => entry.id === "link-issue" ? [...panelActions, entry] : [entry]),
  };
}

/** The sidebar row's name for a workspace (Conductor's `$V`, src/components/sidebarLabel.ts). */
function displayName(w: Workspace): string {
  return workspaceLabel({
    name: w.name,
    workspaceName: w.workspaceName,
    branch: w.branch,
    prTitle: w.prTitle,
    userSetWorkspaceName: w.userSetWorkspaceName,
    targetBranch: labelTargetBranch(w.targetBranch),
  });
}
