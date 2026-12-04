import { app } from '@azure/functions';
import { contentHeaders, expiredPage } from '../domain/content.js';
import { deps } from '../platform/deps.js';
import { fileForTicket } from '../services/content.js';

/**
 * Content host. Artifacts open here as a page of their own, full window (S-20). The only route the platform authentication lets through without the Static Web App
 * (infra/main.bicep, excludedPaths), reached under the Function App's own host name so that artifacts
 * never share an origin with the portal. Reads no principal: the ticket alone decides. The Static Web
 * App blocks this path (web/staticwebapp.config.json).
 */
app.http('content', {
  methods: ['GET'],
  route: 'content/{token}',
  authLevel: 'anonymous',
  handler: async (request, context) => {
    const { store, clock, config } = deps();
    const expired = expiredPage(config.portalOrigin);
    const notFound = { status: 404, headers: expired.headers, body: expired.body };
    try {
      const file = await fileForTicket(store, clock, request.params.token ?? '');
      if (!file) return notFound;
      return { status: 200, headers: contentHeaders(file.contentType, config.portalOrigin), body: file.body };
    } catch (error) {
      context.error('content delivery failed', error);
      return { status: 500, headers: { 'Cache-Control': 'no-store' }, body: 'Error' };
    }
  },
});
