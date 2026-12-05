import { z } from 'zod';
import { ACTIVITY_CURSOR, ACTIVITY_PAGE_DEFAULT, ACTIVITY_PAGE_MAX } from '../domain/activity.js';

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

/** Default expiry of external grants in a workspace (S-76): days, "unlimited", or null for the standard. */
export const defaultExpiry = z.union([z.number().int().min(1).max(730), z.literal('unlimited'), z.null()]);

/** PATCH of a workspace: a new name, a new default expiry, or both. */
export const updateWorkspace = z.object({ name: name.optional(), defaultExpiry: defaultExpiry.optional() })
  .refine((value) => value.name !== undefined || value.defaultExpiry !== undefined, 'give name or defaultExpiry');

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

/** Without expiresAt the default of the artifact's workspace applies, otherwise 30 days (S-76); null is unlimited. */
export const createGrant = z.object({
  email: z.string().trim().min(3).max(254),
  expiresAt: isoDate.nullable().optional(),
});

export const changeGrant = z.object({ expiresAt: isoDate.nullable() });

export const id = z.uuid();

/** Path of the routes for the history of files (S-73): the artifact, and one earlier file of it. */
export const artifactRef = z.object({ artifactId: z.uuid() });
export const earlierFileRef = z.object({ artifactId: z.uuid(), earlierFileId: z.uuid() });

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

/** Paging of the activity log (S-70): newest first, "after" is the "next" of the page before. */
export const activityQuery = z.object({
  limit: z.coerce.number().int().min(1).max(ACTIVITY_PAGE_MAX).default(ACTIVITY_PAGE_DEFAULT),
  after: z.string().max(100).regex(ACTIVITY_CURSOR).optional(),
});
