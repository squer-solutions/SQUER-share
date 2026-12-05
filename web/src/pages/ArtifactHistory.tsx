import { useCallback, useState } from 'react';
import { formatDateTime, useI18n } from '../i18n/index.js';
import { adminApi } from '../lib/api.js';
import type { ArtifactDetails, VariantKey } from '../lib/types.js';
import { deviceOf, languageOf } from '../lib/variants.js';
import { ActivityList } from './ActivityList.js';
import { GrantsTable } from './ExternalShare.js';
import { InviteDialog, type InviteTarget } from './InviteDialog.js';

interface Props {
  details: ArtifactDetails;
  senderEmail: string;
  onChanged(): void;
  onNotice(notice: { text: string; ok: boolean }): void;
}

/**
 * "Views & history": who was invited, with status and expiry, every view of the artifact and the
 * activity log (who changed, shared or deleted what). All of it needs the right "view".
 */
export function ArtifactHistory({ details, senderEmail, onChanged, onNotice }: Props) {
  const { t, language } = useI18n();
  const { artifact, access } = details;
  const [inviting, setInviting] = useState<InviteTarget | null>(null);
  const variantName = (key: VariantKey) =>
    t('variant_label', { language: t(`lang_${languageOf(key)}`), device: t(`device_${deviceOf(key)}`) });
  const loadActivity = useCallback((limit: number, after?: string) => adminApi.activity(artifact.id, limit, after), [artifact.id]);

  return (
    <>
      <section className="panel">
        <h2>{t('grantsTitle')}</h2>
        <GrantsTable artifactId={artifact.id} grants={details.grants} canShare={access.share && artifact.deletedAt === null}
          onChanged={onChanged} onInvite={setInviting} />
      </section>
      <section className="panel">
        <h2>{t('viewsTitle')}</h2>
        {details.views.length === 0 ? <p className="muted">{t('viewsEmpty')}</p> : (
          <div className="tablewrap"><table>
            <tbody>
              {details.views.slice(0, 100).map((view) => (
                <tr key={view.id}>
                  <td>{formatDateTime(language, view.at)}</td><td>{view.email}</td><td className="small muted">{variantName(view.variant)}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </section>
      <section className="panel">
        <div className="panel-head"><h2>{t('activityTitle')}</h2><span className="small muted">{t('activityHint')}</span></div>
        <ActivityList load={loadActivity} refresh={`${artifact.updatedAt}${details.grants.map((grant) => `${grant.expiresAt}${grant.revokedAt}${grant.lastInvitationAt}`).join()}`} />
      </section>
      {inviting && (
        <InviteDialog artifact={artifact} target={inviting} senderEmail={senderEmail} onCancel={() => setInviting(null)}
          onDone={(text, ok) => { setInviting(null); onNotice({ text, ok }); onChanged(); }} />
      )}
    </>
  );
}
