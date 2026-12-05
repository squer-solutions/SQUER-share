import { app } from '@azure/functions';
import { personExpiry, personExtend, personRef, usersQuery } from '../contracts/schemas.js';
import { deps } from '../platform/deps.js';
import { INTERNAL, json, readJson, withRole } from '../platform/http.js';
import { usersPage } from '../services/overview.js';
import * as people from '../services/people.js';
import { deletePerson } from '../services/personDelete.js';

/**
 * The page "Benutzer": externals and internal people with access to artifacts the caller may see.
 * GET returns the whole list. POST reads only, too: it takes search text, kind, status, limit and
 * cursor in the body (S-81), because a search text and a cursor hold e-mail addresses, and those
 * never travel in a URL. The answer carries items, nextCursor, total and counts.
 */
app.http('adminOverviewUsers', {
  methods: ['GET', 'POST'],
  route: 'manage/overview/users',
  authLevel: 'anonymous',
  handler: withRole(INTERNAL, async ({ request, principal }) => {
    const { store, clock, internalDomains } = deps();
    const query = request.method === 'POST' ? await readJson(request, usersQuery) : {};
    return json(200, await usersPage(store, clock, principal, query, internalDomains));
  }),
});

app.http('peopleRevoke', {
  methods: ['POST'],
  route: 'manage/people/revoke',
  authLevel: 'anonymous',
  handler: withRole(INTERNAL, async ({ request, principal }) => {
    const input = await readJson(request, personRef);
    return json(200, await people.revokeAllGrants(deps(), principal, input.email));
  }),
});

app.http('peopleExpiry', {
  methods: ['POST'],
  route: 'manage/people/expiry',
  authLevel: 'anonymous',
  handler: withRole(INTERNAL, async ({ request, principal }) => {
    const input = await readJson(request, personExpiry);
    return json(200, await people.changeAllExpiries(deps(), principal, input.email, input.expiresAt));
  }),
});

app.http('peopleExtend', {
  methods: ['POST'],
  route: 'manage/people/extend',
  authLevel: 'anonymous',
  handler: withRole(INTERNAL, async ({ request, principal }) => {
    const input = await readJson(request, personExtend);
    return json(200, await people.extendExpiring(deps(), principal, input.email, input.days));
  }),
});

app.http('peopleRemoveMember', {
  methods: ['POST'],
  route: 'manage/people/remove-member',
  authLevel: 'anonymous',
  handler: withRole(INTERNAL, async ({ request, principal }) => {
    const input = await readJson(request, personRef);
    return json(200, await people.removeFromAll(deps(), principal, input.email));
  }),
});

/**
 * "Person löschen" (S-82): removes an external person for good, admins only (checked in the
 * service). The address travels in the body, never in a URL.
 */
app.http('peopleDelete', {
  methods: ['POST'],
  route: 'manage/people/delete',
  authLevel: 'anonymous',
  handler: withRole(INTERNAL, async ({ request, principal }) => {
    const input = await readJson(request, personRef);
    return json(200, await deletePerson(deps(), principal, input.email));
  }),
});
