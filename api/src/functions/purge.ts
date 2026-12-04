import { app } from '@azure/functions';
import { deps } from '../platform/deps.js';
import { purgeExpiredTrash } from '../services/trash.js';

/**
 * Daily at 02:30 UTC: deletes for good what has been in the trash for 30 days (services/trash.ts).
 * The only place where the system deletes by itself (Johannes, 04.12.2026).
 */
app.timer('purgeTrash', {
  schedule: '0 30 2 * * *',
  handler: async (_timer, context) => {
    const { store, clock } = deps();
    const purged = await purgeExpiredTrash(store, clock);
    context.log('trash purged', { count: purged.length, artifacts: purged });
  },
});
