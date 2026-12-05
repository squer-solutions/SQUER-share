import { useState } from 'react';
import { Icon } from '../components/Icon.js';
import { useI18n } from '../i18n/index.js';
import type { ArtifactDetails } from '../lib/types.js';
import { useEscape } from '../lib/useEscape.js';
import { GrantsTable, InviteForm } from './ExternalShare.js';
import { InviteDialog, type InviteTarget } from './InviteDialog.js';
import { Members } from './Members.js';

interface Props {
  details: ArtifactDetails;
  senderEmail: string;
  admin: boolean;
  onChanged(): void;
  /** Copies the link and says how it went; the dialog shows that itself, because it covers the page. */
  onCopyLink(): Promise<{ text: string; ok: boolean }>;
  onClose(): void;
}

/**
 * One dialog for sharing, with two tabs: "Internal (SQUER)" with the three levels, and "External
 * (customers)" with the invitation and the people invited. Both tabs are the existing building
 * blocks (Members, InviteDialog), only arranged here.
 */
export function ShareDialog({ details, senderEmail, admin, onChanged, onCopyLink, onClose }: Props) {
  const { t } = useI18n();
  const { artifact, access, place } = details;
  const [tab, setTab] = useState<'internal' | 'external'>('internal');
  const [inviting, setInviting] = useState<InviteTarget | null>(null);
  const [notice, setNotice] = useState<{ text: string; ok: boolean } | null>(null);
  const title = t('shareTitle', { title: artifact.title });
  useEscape(onClose);

  return (
    <div className="dialog wide" role="dialog" aria-modal="true" aria-label={title}>
      <div className="panel">
        <div className="dialog-head">
          <h2>{title}</h2>
          <button type="button" className="dots" aria-label={t('close')} title={t('close')} onClick={onClose}><Icon name="close" /></button>
        </div>
        <div className="tabs" role="tablist">
          {(['internal', 'external'] as const).map((item) => (
            <button type="button" role="tab" key={item} aria-selected={tab === item} className={tab === item ? 'on' : ''}
              onClick={() => setTab(item)}>{t(`shareTab_${item}`)}</button>
          ))}
        </div>
        {notice && <p className={notice.ok ? 'notice' : 'warnbox'} role="status">{notice.text}</p>}
        {tab === 'internal' && (
          <Members artifact={artifact} access={access} senderEmail={senderEmail} admin={admin} onChanged={onChanged}
            {...(place.workspace ? { workspace: place.workspace } : {})} />
        )}
        {tab === 'external' && (
          <section className="stack">
            <p className="small muted">{t('shareExternalHint')}</p>
            {access.share ? <InviteForm onInvite={setInviting} {...(place.workspace ? { workspace: place.workspace } : {})} /> : <p className="small muted">{t('inviteNoRight')}</p>}
            <h2>{t('grantsTitle')}</h2>
            <GrantsTable artifactId={artifact.id} grants={details.grants} canShare={access.share} onChanged={onChanged} onInvite={setInviting} />
          </section>
        )}
        <div className="actions between">
          <button type="button" className="btn" onClick={() => { void onCopyLink().then(setNotice); }}><Icon name="link" />{t('detailCopyLink')}</button>
          <button type="button" className="btn primary" onClick={onClose}>{t('shareDone')}</button>
        </div>
      </div>
      {inviting && (
        <InviteDialog artifact={artifact} target={inviting} senderEmail={senderEmail} onCancel={() => setInviting(null)}
          onDone={(text, ok) => { setInviting(null); setNotice({ text, ok }); setTab('external'); onChanged(); }} />
      )}
    </div>
  );
}
