import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { formatDate, formatDateTime, useI18n } from '../i18n/index.js';
import { adminApi } from '../lib/api.js';
import { expiryFrom } from '../lib/invitation.js';
import { navigate } from '../lib/router.js';
import type { ArtifactDetails, GrantView } from '../lib/types.js';
import { ExpiryPicker } from './ExpiryPicker.js';
import { Frame } from './Frame.js';
import { InviteDialog } from './InviteDialog.js';

function GrantForm({ artifactId, onSaved }: { artifactId: string; onSaved(): void }) {
  const { t } = useI18n();
  const [email, setEmail] = useState('');
  const [choice, setChoice] = useState('30');
  const [date, setDate] = useState('');
  const [failed, setFailed] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setFailed(false);
    try {
      await adminApi.grant(artifactId, email, expiryFrom(choice, date, new Date()));
      setEmail('');
      onSaved();
    } catch {
      setFailed(true);
    }
  }

  return (
    <form className="row" onSubmit={submit}>
      <input type="email" required placeholder={t('grantEmail')} value={email} onChange={(e) => setEmail(e.target.value)} />
      <ExpiryPicker choice={choice} date={date} onChange={(c, d) => { setChoice(c); setDate(d); }} />
      <button className="primary">{t('grantAdd')}</button>
      {failed && <span className="error">{t('error')}</span>}
    </form>
  );
}

interface GrantRowProps {
  artifactId: string;
  grant: GrantView;
  onChanged(): void;
  onInvite(grant: GrantView): void;
}

function GrantRow({ artifactId, grant, onChanged, onInvite }: GrantRowProps) {
  const { t, language } = useI18n();
  const [editing, setEditing] = useState(false);
  const [choice, setChoice] = useState('unlimited');
  const [date, setDate] = useState('');
  const active = grant.status === 'active';

  async function saveExpiry() {
    await adminApi.changeExpiry(artifactId, grant.id, expiryFrom(choice, date, new Date()));
    setEditing(false);
    onChanged();
  }

  async function revoke() {
    if (!window.confirm(t('grantRevokeConfirm', { email: grant.email }))) return;
    await adminApi.revoke(artifactId, grant.id);
    onChanged();
  }

  return (
    <tr>
      <td>{grant.email}</td>
      <td><span className={`tag ${grant.status}`}>{t(`grantStatus_${grant.status}`)}</span></td>
      <td>
        {editing ? (
          <span className="row">
            <ExpiryPicker choice={choice} date={date} onChange={(c, d) => { setChoice(c); setDate(d); }} />
            <button onClick={saveExpiry}>{t('detailSave')}</button>
          </span>
        ) : (grant.expiresAt ? formatDate(language, grant.expiresAt) : t('grantUnlimited'))}
      </td>
      <td>{grant.lastViewAt ? formatDateTime(language, grant.lastViewAt) : t('grantNever')} ({grant.views})</td>
      <td>{grant.lastInvitationAt ? formatDateTime(language, grant.lastInvitationAt) : '–'}</td>
      <td className="actions">
        {active && <button onClick={() => onInvite(grant)}>{t('inviteButton')}</button>}
        {active && !editing && <button onClick={() => setEditing(true)}>{t('grantChangeExpiry')}</button>}
        {active && <button className="danger" onClick={revoke}>{t('grantRevoke')}</button>}
      </td>
    </tr>
  );
}

export function AdminArtifact({ id, senderEmail }: { id: string; senderEmail: string }) {
  const { t, language } = useI18n();
  const [details, setDetails] = useState<ArtifactDetails | null>(null);
  const [failed, setFailed] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [preview, setPreview] = useState<string | null>(null);
  const [inviting, setInviting] = useState<GrantView | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(() => {
    adminApi.details(id).then((data) => {
      setDetails(data);
      setTitle(data.artifact.title);
      setDescription(data.artifact.description);
    }, () => setFailed(true));
  }, [id]);

  useEffect(load, [load]);

  if (failed) return <main><p className="error">{t('error')}</p></main>;
  if (!details) return <main><p className="muted">{t('loading')}</p></main>;
  const { artifact } = details;

  async function save(event: FormEvent) {
    event.preventDefault();
    await adminApi.update(id, { title, description });
    load();
  }

  async function replaceFile(file: File | undefined) {
    if (!file) return;
    try {
      await adminApi.upload(id, file);
      setPreview(null);
      load();
    } catch {
      setNotice(t('error'));
    }
  }

  async function showPreview() {
    const result = await adminApi.preview(id);
    setPreview(result.contentUrl);
  }

  return (
    <main>
      <div className="toolbar">
        <button onClick={() => navigate('/admin')}>{t('back')}</button>
        <h1 className="inline">{artifact.title}</h1>
      </div>
      {artifact.archivedAt && <p className="notice">{t('detailArchivedHint')}</p>}
      {notice && <p className="notice">{notice}</p>}

      <form className="panel" onSubmit={save}>
        <label>{t('adminTitleField')}<input required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} /></label>
        <label>{t('adminDescriptionField')}
          <textarea rows={2} maxLength={2000} value={description} onChange={(e) => setDescription(e.target.value)} />
        </label>
        <p className="muted small">
          {t('detailFile')}: {artifact.fileName || '–'} · {Math.ceil(artifact.sizeBytes / 1024)} KB · {formatDateTime(language, artifact.updatedAt)} · {artifact.updatedBy}
        </p>
        <div className="actions">
          <button className="primary">{t('detailSave')}</button>
          <label className="button">{t('detailReplace')}
            <input hidden type="file" accept=".html,.htm,.pdf,.png,.jpg,.jpeg,.svg,.webp" onChange={(e) => replaceFile(e.target.files?.[0])} />
          </label>
          {artifact.hasFile && <button type="button" onClick={showPreview}>{t('detailPreview')}</button>}
          <button type="button" onClick={async () => { await adminApi.update(id, { archived: !artifact.archivedAt }); load(); }}>
            {artifact.archivedAt ? t('detailUnarchive') : t('detailArchive')}
          </button>
        </div>
      </form>

      {preview && <Frame url={preview} contentType={artifact.contentType} title={artifact.title} />}

      <section className="panel">
        <h2>{t('grantsTitle')}</h2>
        <GrantForm artifactId={id} onSaved={load} />
        {details.grants.length === 0 ? <p className="muted">{t('grantEmpty')}</p> : (
          <div className="scroll"><table>
            <thead>
              <tr>
                <th>{t('grantEmail')}</th><th /><th>{t('grantExpires')}</th>
                <th>{t('grantLastView')}</th><th>{t('grantInvited')}</th><th />
              </tr>
            </thead>
            <tbody>
              {details.grants.map((grant) => (
                <GrantRow key={grant.id} artifactId={id} grant={grant} onChanged={load} onInvite={setInviting} />
              ))}
            </tbody>
          </table></div>
        )}
      </section>

      <section className="panel">
        <h2>{t('viewsTitle')}</h2>
        {details.views.length === 0 ? <p className="muted">{t('viewsEmpty')}</p> : (
          <ul className="plain">
            {details.views.slice(0, 100).map((view) => (
              <li key={view.id}>{formatDateTime(language, view.at)} · {view.email}</li>
            ))}
          </ul>
        )}
      </section>

      {inviting && (
        <InviteDialog
          artifact={artifact}
          grant={inviting}
          senderEmail={senderEmail}
          onCancel={() => setInviting(null)}
          onDone={() => { setInviting(null); setNotice(t('inviteSent')); load(); }}
        />
      )}
    </main>
  );
}
