import { z } from 'zod';
import { MAX_CURSOR_LENGTH, MAX_PAGE_SIZE } from '../domain/paging.js';
import { MAX_SEARCH_LENGTH } from '../domain/search.js';

const isoDate = z.string().max(40).refine((value) => Number.isFinite(Date.parse(value)), 'not a date');

export const claim = z.object({ typ: z.string().max(512), val: z.string().max(4096) });

/** Body that Static Web Apps posts to the rolesSource after sign-in. */
export const rolesRequest = z.object({
  identityProvider: z.string().max(64),
  claims: z.array(claim).max(500).optional(),
});

/** Where an artifact lies: no workspace is the person's private space; folders exist only in workspaces. */
export const place = z.object({
  workspaceId: z.uuid().nullable().optional(),
  folderId: z.uuid().nullable().optional(),
});

export const createArtifact = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2000).default(''),
  titleEn: z.string().trim().max(200).default(''),
  descriptionEn: z.string().trim().max(2000).default(''),
  ...place.shape,
});

const name = z.string().trim().min(1).max(80);

export const workspaceName = z.object({ name });

export const createFolder = z.object({ name, parentId: z.uuid().nullable().optional() });

export const updateFolder = z.object({ name: name.optional(), parentId: z.uuid().nullable().optional() });

export const updateArtifact = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().trim().max(2000).optional(),
  titleEn: z.string().trim().max(200).optional(),
  descriptionEn: z.string().trim().max(2000).optional(),
  archived: z.boolean().optional(),
});

export const variant = z.enum(['de-desktop', 'de-mobile', 'en-desktop', 'en-mobile']);

/** What the viewer asks for; the API picks the best available variant. */
export const openRequest = z.object({
  language: z.enum(['de', 'en']).default('de'),
  device: z.enum(['desktop', 'mobile']).default('desktop'),
});

export const createGrant = z.object({
  email: z.string().trim().min(3).max(254),
  expiresAt: isoDate.nullable(),
});

export const changeGrant = z.object({ expiresAt: isoDate.nullable() });

export const id = z.uuid();

export const listFilter = z.enum(['mine', 'shared', 'all']).default('all');

export const member = z.object({
  email: z.string().trim().min(3).max(254),
  level: z.enum(['read', 'share', 'edit']),
});

export const changeOwner = z.object({ email: z.string().trim().min(3).max(254) });

/** Actions of the page "Benutzer" on all artifacts of one person; the address travels in the body, never in the URL. */
const personEmail = z.string().trim().min(3).max(254);
export const personRef = z.object({ email: personEmail });
export const personExpiry = z.object({ email: personEmail, expiresAt: isoDate.nullable() });
export const personExtend = z.object({ email: personEmail, days: z.union([z.literal(30), z.literal(90)]) });

/** Query parameters of a paged list (S-80); all optional. Without limit the whole list comes in one page. */
const paging = {
  q: z.string().trim().max(MAX_SEARCH_LENGTH).optional(),
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).optional(),
  cursor: z.string().min(1).max(MAX_CURSOR_LENGTH).optional(),
};

/** GET manage/artifacts: search text, page and sort order. */
export const artifactListQuery = z.object({ ...paging, sort: z.enum(['updated', 'title']).default('updated') });

/** POST manage/overview/users: search text, kind, status and page, in the body. */
export const usersQuery = z.object({
  ...paging,
  kind: z.enum(['all', 'external', 'internal']).default('all'),
  status: z.enum(['active', 'expired', 'revoked']).optional(),
});
