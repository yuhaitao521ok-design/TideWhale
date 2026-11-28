/**
 * Active workspace selection for the dashboard.
 *
 * The dashboard is workspace-aware only for watchlists (Phase 3); the choice
 * lives in localStorage so it survives reloads and applies to every cloud
 * request. Switching triggers a full reload — that is deliberate: the sync
 * state (`cloudListId`, version refs, per-list caches) is tied to one list and
 * reloading is the cheapest way to guarantee no cross-workspace writes.
 */

export const ACTIVE_WORKSPACE_KEY = "data-insider.active-workspace.v1";

export function readActiveWorkspace(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(ACTIVE_WORKSPACE_KEY) ?? "";
  } catch {
    return "";
  }
}

export function writeActiveWorkspace(workspaceId: string): void {
  if (typeof window === "undefined") return;
  try {
    if (workspaceId) window.localStorage.setItem(ACTIVE_WORKSPACE_KEY, workspaceId);
    else window.localStorage.removeItem(ACTIVE_WORKSPACE_KEY);
  } catch {
    // Private mode / storage disabled: fall back to the personal workspace.
  }
}

/** Appends `?workspaceId=` (or `&…`) when a workspace is selected. */
export function withWorkspace(path: string, workspaceId: string): string {
  if (!workspaceId) return path;
  const separator = path.includes("?") ? "&" : "?";
  return `${path}${separator}workspaceId=${encodeURIComponent(workspaceId)}`;
}

/** Stored selection wins only while the user still belongs to that workspace. */
export function pickActiveWorkspace(availableIds: string[], stored: string): string {
  if (!stored) return "";
  return availableIds.includes(stored) ? stored : "";
}
