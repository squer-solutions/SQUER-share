import { app } from '@azure/functions';
import { rolesRequest } from '../contracts/schemas.js';
import { rolesFor } from '../domain/roles.js';
import { deps } from '../platform/deps.js';
import { json } from '../platform/http.js';

/**
 * rolesSource of Static Web Apps: called by the platform after every sign-in with the claims of the
 * identity provider. Derives the roles from the claims only; reads and stores nothing.
 */
app.http('roles', {
  methods: ['POST'],
  route: 'roles',
  authLevel: 'anonymous',
  handler: async (request) => {
    const raw = await request.text();
    if (raw.length > 512 * 1024) return json(200, { roles: [] });
    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      return json(200, { roles: [] });
    }
    const parsed = rolesRequest.safeParse(body);
    if (!parsed.success) return json(200, { roles: [] });
    const { config } = deps();
    const roles = rolesFor(parsed.data.identityProvider, parsed.data.claims ?? [], config);
    return json(200, { roles });
  },
});
