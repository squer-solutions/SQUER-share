import { cleanDetail, type ActivityDetail, type ActivityKind } from '../domain/activity.js';
import type { Clock, Ids, ShareStore } from '../domain/ports.js';
import type { Principal } from '../domain/types.js';

/**
 * Writing side of the activity log (S-70). Every service that changes an artifact or a workspace
 * calls recordActivity after the change is stored, so the portal and the MCP connector log alike.
 * Reading is in services/activity.ts.
 */
export interface ActivityLogDeps {
  store: ShareStore;
  clock: Clock;
  ids: Ids;
}

/** What an event is about: an artifact (with the workspace it lies in) or a workspace alone. */
export interface ActivityTarget {
  /** Id of the artifact; absent for events of a workspace. */
  id?: string;
  workspaceId?: string | null;
}

/**
 * Appends one event. Never throws: the change it describes is already stored, and a log that
 * cannot be written must not turn it into an error. A failure is reported in the log of the
 * Function App, without addresses.
 */
export async function recordActivity(
  deps: ActivityLogDeps, principal: Principal, kind: ActivityKind, target: ActivityTarget,
  detail: ActivityDetail | (() => Promise<ActivityDetail>) = {},
): Promise<void> {
  const artifactId = target.id ?? null;
  const workspaceId = target.workspaceId ?? null;
  try {
    await deps.store.addActivity({
      id: deps.ids.id(),
      at: deps.clock.now().toISOString(),
      actor: principal.email,
      kind,
      artifactId,
      workspaceId,
      detail: cleanDetail(typeof detail === 'function' ? await detail() : detail),
    });
  } catch (error) {
    console.error('activity not recorded', { kind, artifactId, workspaceId, reason: error instanceof Error ? error.name : 'unknown' });
  }
}
