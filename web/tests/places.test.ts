import { describe, expect, it } from 'vitest';
import { share as de } from '../src/i18n/de/share.js';
import { share as en } from '../src/i18n/en/share.js';
import { returnPath } from '../src/lib/login.js';
import {
  artifactPath, avatarTone, displayName, fileKind, folderTargets, folderTrail, folderTree, initials, mayMove, placePath, samePlace, statusOf,
  type Place,
} from '../src/lib/places.js';
import { parseRoute } from '../src/lib/routes.js';
import type { FolderView, WorkspaceView } from '../src/lib/types.js';

const ID = '0f8fad5b-d9cb-469f-a165-70867728950e';
const FOLDER = '1f8fad5b-d9cb-469f-a165-70867728950e';

describe('routes of the artifact area', () => {
  const places: Place[] = [
    { kind: 'mine' }, { kind: 'shared' }, { kind: 'all' },
    { kind: 'workspace', workspaceId: ID, folderId: null }, { kind: 'workspace', workspaceId: ID, folderId: FOLDER },
  ];

  it('gives every place a path the router reads back', () => {
    for (const place of places) expect(parseRoute(placePath(place))).toEqual({ page: 'adminList', place });
    expect(placePath({ kind: 'mine' })).toBe('/admin');
    expect(parseRoute(placePath({ kind: 'trash' }))).toEqual({ page: 'trash' });
    expect(samePlace(places[3] ?? { kind: 'mine' }, { kind: 'workspace', workspaceId: ID, folderId: null })).toBe(true);
    expect(samePlace(places[3] ?? { kind: 'mine' }, places[4] ?? { kind: 'mine' })).toBe(false);
  });

  it('opens the preview first; editing, sharing and history have their own links', () => {
    expect(parseRoute(artifactPath(ID))).toEqual({ page: 'adminArtifact', id: ID });
    expect(parseRoute(artifactPath(ID, 'edit'))).toEqual({ page: 'adminArtifact', id: ID, view: 'edit' });
    expect(parseRoute(artifactPath(ID, 'share'))).toEqual({ page: 'adminArtifact', id: ID, view: 'share' });
    expect(parseRoute(artifactPath(ID, 'history'))).toEqual({ page: 'adminArtifact', id: ID, view: 'history' });
    expect(artifactPath(ID, 'edit')).toBe(`/admin/a/${ID}/bearbeiten`);
  });

  it('knows no other paths', () => {
    for (const path of [`/admin/a/${ID}/loeschen`, '/admin/w/not-an-id', `/admin/w/${ID}/o/x`, `/admin/w/${ID}/o`, '/admin/geteilt/x', `/w/${ID}`]) {
      expect(parseRoute(path), path).toEqual({ page: 'unknown' });
    }
  });

  it('returns to these pages after sign-in', () => {
    expect(returnPath(`/admin/w/${ID}/o/${FOLDER}`)).toBe(`/admin/w/${ID}/o/${FOLDER}`);
    expect(returnPath(artifactPath(ID, 'share'))).toBe(artifactPath(ID, 'share'));
  });
});

describe('folder tree', () => {
  const folder = (id: string, parentId: string | null, name = id): FolderView => ({ id, workspaceId: ID, parentId, name, artifacts: 0 });
  const folders = [folder('b', null, 'Beta'), folder('a', null, 'Alpha'), folder('a1', 'a'), folder('a11', 'a1')];

  it('orders by name with the depth of each folder', () => {
    expect(folderTree(folders).map((entry) => `${entry.depth}:${entry.folder.id}`)).toEqual(['0:a', '1:a1', '2:a11', '0:b']);
  });

  it('builds the trail from the top level and survives cycles', () => {
    expect(folderTrail(folders, 'a11').map((item) => item.id)).toEqual(['a', 'a1', 'a11']);
    expect(folderTrail(folders, null)).toEqual([]);
    expect(folderTrail([folder('x', 'y'), folder('y', 'x')], 'x').length).toBe(2);
  });

  it('offers no target inside the folder that moves', () => {
    expect(folderTargets(folders, 'a').map((entry) => entry.folder.id)).toEqual(['b']);
    expect(folderTargets(folders, 'a11').map((entry) => entry.folder.id)).toEqual(['a', 'a1', 'b']);
  });
});

describe('status: active, deactivated, draft, trash', () => {
  const file = { key: 'de-desktop' as const, fileName: 'x.html', contentType: 'text/html', sizeBytes: 1, uploadedAt: '', uploadedBy: '' };
  const base = { deletedAt: null, archivedAt: null, variants: [file], members: [], workspaceId: null };
  const member = { email: 'x@squer.io', level: 'read' as const, addedAt: '', addedBy: '' };

  it('is a draft without a file or while never shared', () => {
    expect(statusOf({ ...base, variants: [] }, 3)).toBe('draft');
    expect(statusOf(base, 0)).toBe('draft');
  });

  it('is active once shared: a grant, a member or a workspace', () => {
    expect(statusOf(base, 1)).toBe('active');
    expect(statusOf({ ...base, members: [member] }, 0)).toBe('active');
    expect(statusOf({ ...base, workspaceId: ID }, 0)).toBe('active');
  });

  it('shows deactivated and trash before everything else', () => {
    expect(statusOf({ ...base, archivedAt: '2026-12-01T00:00:00Z' }, 1)).toBe('inactive');
    expect(statusOf({ ...base, archivedAt: '2026-12-01T00:00:00Z', deletedAt: '2026-12-02T00:00:00Z' }, 1)).toBe('trash');
  });

  it('has a text for every status in both languages, and no archive anywhere', () => {
    for (const status of ['active', 'inactive', 'draft', 'trash'] as const) {
      expect(de[`status_${status}`]).not.toBe('');
      expect(en[`status_${status}`]).not.toBe('');
    }
    for (const texts of [de, en]) {
      expect(Object.values(texts).join('\n').toLowerCase()).not.toContain('archiv');
    }
  });
});

describe('people and files', () => {
  it('derives initials, a name and a stable colour from an address', () => {
    expect(initials('anna.kollegin@squer.io')).toBe('AK');
    expect(initials('eva@squer.io')).toBe('EV');
    expect(initials('a.b.c@squer.io')).toBe('AC');
    expect(initials('')).toBe('?');
    expect(displayName('johannes.sieder@squer.io')).toBe('Johannes Sieder');
    expect(displayName('eva@squer.io')).toBe('Eva');
    expect(avatarTone('eva@squer.io')).toBe(avatarTone('eva@squer.io'));
    expect(avatarTone('eva@squer.io')).toBeLessThan(6);
  });

  it('picks the icon from the file type', () => {
    expect(fileKind('text/html; charset=utf-8')).toBe('html');
    expect(fileKind('application/pdf')).toBe('pdf');
    expect(fileKind('image/svg+xml')).toBe('image');
    expect(fileKind(undefined)).toBe('none');
  });
});

describe('who may move an artifact', () => {
  const workspace = (id: string, level: WorkspaceView['level']): WorkspaceView =>
    ({ id, name: id, members: [], defaultExpiry: null, createdAt: '', createdBy: '', level, folders: [], artifacts: 0 });

  it('needs edit on the artifact and edit in the workspace it lies in', () => {
    const spaces = [workspace('w1', 'edit'), workspace('w2', 'share')];
    expect(mayMove({ workspaceId: null }, true, spaces)).toBe(true);
    expect(mayMove({ workspaceId: null }, false, spaces)).toBe(false);
    expect(mayMove({ workspaceId: null }, true, [workspace('w2', 'share')])).toBe(false);
    expect(mayMove({ workspaceId: 'w1' }, true, spaces)).toBe(true);
    expect(mayMove({ workspaceId: 'w2' }, true, spaces)).toBe(false);
    expect(mayMove({ workspaceId: 'unknown' }, true, spaces)).toBe(false);
  });
});
