import { app } from '@azure/functions';
import { contentHeaders, expiredPage, portalOnlyPage } from '../domain/content.js';
import { deps } from '../platform/deps.js';
import { deliver } from '../services/content.js';

/**
 * Content host. The portal shows artifacts in a frame that loads this route. The only route the
 * platform authentication lets through without the Static Web App (infra/main.bicep, excludedPaths),
 * reached under the Function App's own host name so that artifacts never share an origin with the
 * portal. Reads no principal: the ticket alone decides, and it is delivered once (S-31). A ticket
 * URL opened directly in the address bar gets a notice instead and does not use up the ticket. The
 * Static Web App blocks this path (web/staticwebapp.config.json).
 */
app.http('content', {
  methods: ['GET'],
  route: 'content/{token}',
  authLevel: 'anonymous',
  handler: async (request, context) => {
    const { store, clock, config } = deps();
    try {
      const result = await deliver(store, clock, request.params.token ?? '', request.headers.get('sec-fetch-dest'));
      if (result.outcome === 'direct') {
        const notice = portalOnlyPage(config.portalOrigin);
        return { status: 403, headers: notice.headers, body: notice.body };
      }
      if (result.outcome === 'gone') {
        const expired = expiredPage(config.portalOrigin);
        return { status: 404, headers: expired.headers, body: expired.body };
      }
      const { file } = result;
      return { status: 200, headers: contentHeaders(file.contentType, config.portalOrigin), body: file.body };
    } catch (error) {
      context.error('content delivery failed', error);
      return { status: 500, headers: { 'Cache-Control': 'no-store' }, body: 'Error' };
    }
  },
});
