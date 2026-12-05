import type { Clock, Ids } from '../src/domain/ports.js';
import type { ShareStore } from '../src/domain/ports.js';
import type { MemberLevel, Principal } from '../src/domain/types.js';
import { MemoryDirectory } from '../src/store/memoryDirectory.js';
import { MemoryStore } from '../src/store/memoryStore.js';

export function fixedClock(start = '2026-12-01T10:00:00.000Z') {
  let current = new Date(start);
  const clock: Clock = { now: () => new Date(current) };
  return { clock, advance: (ms: number) => { current = new Date(current.getTime() + ms); } };
}

export function sequentialIds(): Ids {
  let counter = 0;
  return {
    id: () => `00000000-0000-4000-8000-${String(++counter).padStart(12, '0')}`,
    token: () => `tok${String(++counter).padStart(4, '0')}${'x'.repeat(40)}`,
  };
}

export const admin: Principal = { id: 'a1', provider: 'aad', email: 'anna@squer.io', roles: ['share_admin', 'employee'] };
export const employee: Principal = { id: 'e1', provider: 'aad', email: 'eva@squer.io', roles: ['employee'] };
export const colleague: Principal = { id: 'e2', provider: 'aad', email: 'ben@squer.io', roles: ['employee'] };
export const outsider: Principal = { id: 'e3', provider: 'aad', email: 'olaf@squer.io', roles: ['employee'] };
export const guest: Principal = { id: 'g1', provider: 'externalid', email: 'kunde@example.com', roles: ['guest'] };
export const otherGuest: Principal = { id: 'g2', provider: 'externalid', email: 'fremd@example.com', roles: ['guest'] };

export function setup() {
  const store = new MemoryStore();
  const time = fixedClock();
  const ids = sequentialIds();
  const directory = new MemoryDirectory();
  return { store, directory, ...time, ids, contentBaseUrl: 'https://content.test', portalOrigin: 'https://portal.test' };
}

/**
 * Writes a member entry past the services, the way the portal could before internal sharing took
 * SQUER addresses only (S-84): old data that must stay without rights and removable.
 */
export async function seedMember(store: ShareStore, artifactId: string, email: string, level: MemberLevel = 'read'): Promise<void> {
  const artifact = await store.getArtifact(artifactId);
  if (!artifact) throw new Error('artifact missing');
  await store.putArtifact({ ...artifact, members: [...artifact.members, { email, level, addedAt: '2026-11-01T00:00:00.000Z', addedBy: employee.email }] });
}

/** The same for a workspace. */
export async function seedWorkspaceMember(store: ShareStore, workspaceId: string, email: string, level: MemberLevel = 'read'): Promise<void> {
  const workspace = await store.getWorkspace(workspaceId);
  if (!workspace) throw new Error('workspace missing');
  await store.putWorkspace({ ...workspace, members: [...workspace.members, { email, level, addedAt: '2026-11-01T00:00:00.000Z', addedBy: employee.email }] });
}
