import { app } from '@azure/functions';
import { personExpiry, personExtend, personRef } from '../contracts/schemas.js';
import { deps } from '../platform/deps.js';
import { INTERNAL, json, readJson, withRole } from '../platform/http.js';
import { usersOverview } from '../services/overview.js';
import * as people from '../services/people.js';

/** The page "Benutzer": externals and internal people with access to artifacts the caller may see. */
app.http('adminOverviewUsers', {
  methods: ['GET'],
  route: 'manage/overview/users',
  authLevel: 'anonymous',
  handler: withRole(INTERNAL, async ({ principal }) => {
    const { store, clock } = deps();
    return json(200, { items: await usersOverview(store, clock, principal) });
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
