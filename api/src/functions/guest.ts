import { app } from '@azure/functions';
import { id } from '../contracts/schemas.js';
import { ShareError } from '../domain/errors.js';
import { deps } from '../platform/deps.js';
import { json, withRole } from '../platform/http.js';
import { listForGuest, openArtifact } from '../services/guest.js';

app.http('guestList', {
  methods: ['GET'],
  route: 'me/artifacts',
  authLevel: 'anonymous',
  handler: withRole('guest', async ({ principal }) => json(200, { items: await listForGuest(deps(), principal) })),
});

app.http('guestOpen', {
  methods: ['POST'],
  route: 'me/artifacts/{id}/open',
  authLevel: 'anonymous',
  handler: withRole('guest', async ({ request, principal }) => {
    const artifactId = id.safeParse(request.params.id);
    if (!artifactId.success) throw new ShareError('not_found', 'artifact not found');
    return json(200, await openArtifact(deps(), principal, artifactId.data));
  }),
});
