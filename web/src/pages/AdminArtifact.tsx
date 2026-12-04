import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { formatDate, formatDateTime, useI18n } from '../i18n/index.js';
import { adminApi } from '../lib/api.js';
import { expiryFrom } from '../lib/invitation.js';
import { portalUrl } from '../lib/portal.js';
import { navigate } from '../lib/router.js';
import { previewPath, viewerPath } from '../lib/routes.js';
import { isAdmin, type Artifact, type ArtifactDetails, type GrantView, type Me, type VariantKey } from '../lib/types.js';
import { deviceOf, languageOf, variantFromFileName } from '../lib/variants.js';
import { ACCEPT } from './AdminList.js';
import { ExpiryPicker } from './ExpiryPicker.js';
import { worstVerdict } from './InspectionReport.js';
import { InviteDialog, type InviteTarget } from './InviteDialog.js';
import { Members } from './Members.js';
import { VariantSlots } from './VariantSlots.js';

function InviteForm({ onInvite }: { onInvite(target: InviteTarget): void }) {
  const { t } = useI18n();
  const [email, setEmail] = useState('');
  const [choice, setChoice] = useState('30');
  const [date, setDate] = useState('');

  function submit(event: FormEvent) {
    event.preventDefault();
    onInvite({ kind: 'new', email: email.trim().toLowerCase(), expiresAt: expiryFrom(choice, date, new Date()) });
    setEmail('');
  }

  return (
    <form className="stack" onSubmit={submit}>
      <p className="hint small">{t('inviteHint')}</p>
      <div className="row">
        <input type="email" required placeholder={t('inviteEmail')} aria-label={t('inviteEmail')} value={email}
          onChange={(e) => setEmail(e.target.value)} style={{ flex: '1 1 240px' }} />
        <ExpiryPicker choice={choice} date={date} onChange={(c, d) => { setChoice(c); setDate(d); }} />
        <button className="btn primary">{t('inviteStart')}</button>
      </div>
    </form>
  );
}

interface GrantRowProps {
  artifactId: string;
  grant: GrantView;
  canShare: boolean;
  onChanged(): void;
  onInvite(target: InviteTarget): void;
}

function GrantRow({ artifactId, grant, canShare, onChanged, onInvite }: GrantRowProps) {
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
      <td><strong>{grant.email}</strong><br /><span className="small muted">{grant.createdBy}</span></td>
      <td><span className={`tag ${grant.status}`}>{t(`grantStatus_${grant.status}`)}</span></td>
      <td>
        {editing ? (
          <span className="row">
            <ExpiryPicker choice={choice} date={date} onChange={(c, d) => { setChoice(c); setDate(d); }} />
            <button className="btn small primary" onClick={saveExpiry}>{t('save')}</button>
          </span>
        ) : (grant.expiresAt ? formatDate(language, grant.expiresAt) : t('grantUnlimited'))}
      </td>
      <td>
        {grant.lastInvitationAt ? formatDateTime(language, grant.lastInvitationAt)
          : <span className="tag expired">{t('grantNotInvited')}</span>}
      </td>
      <td>{grant.lastViewAt ? formatDateTime(language, grant.lastViewAt) : t('never')} <span className="muted">({grant.views})</span></td>
      <td>
        {active && canShare && (
          <div className="actions">
            <button className="btn small" onClick={() => onInvite({ kind: 'again', grantId: grant.id, email: grant.email, expiresAt: grant.expiresAt })}>
              {t('grantInviteAgain')}
            </button>
            {!editing && <button className="btn small" onClick={() => setEditing(true)}>{t('grantChangeExpiry')}</button>}
            <button className="btn small danger" onClick={revoke}>{t('grantRevoke')}</button>
          </div>
        )}
      </td>
    </tr>
  );
}

/** Purge date of an artifact in the trash; the API keeps it 30 days (api/src/domain/trash.ts). */
function purgeDate(deletedAt: string): string {
  return new Date(new Date(deletedAt).getTime() + 30 * 24 * 60 * 60 * 1000).toISOString();
}

export function AdminArtifact({ id, me }: { id: string; me: Me }) {
  const senderEmail = me.email;
  const { t, language } = useI18n();
  const [details, setDetails] = useState<ArtifactDetails | null>(null);
  const [failed, setFailed] = useState(false);
  const [texts, setTexts] = useState({ title: '', description: '', titleEn: '', descriptionEn: '' });
  const [inviting, setInviting] = useState<InviteTarget | null>(null);
  const [notice, setNotice] = useState<{ text: string; ok: boolean } | null>(null);
  const [fresh, setFresh] = useState<readonly VariantKey[]>([]);

  const load = useCallback(() => {
    adminApi.details(id).then((data) => {
      setDetails(data);
      const { title, description, titleEn, descriptionEn } = data.artifact;
      setTexts({ title, description, titleEn, descriptionEn });
    }, () => setFailed(true));
  }, [id]);

  useEffect(load, [load]);

  if (failed) return <main><p className="error">{t('error')}</p></main>;
  if (!details) return <main><p className="muted">{t('loading')}</p></main>;
  const { artifact, access } = details;
  const deleted = artifact.deletedAt !== null;
  const set = (key: keyof typeof texts) => (value: string) => setTexts({ ...texts, [key]: value });
  const variantName = (key: VariantKey) =>
    t('variant_label', { language: t(`lang_${languageOf(key)}`), device: t(`device_${deviceOf(key)}`) });

  async function save(event: FormEvent) {
    event.preventDefault();
    await adminApi.update(id, texts);
    load();
  }

  /** After an upload: the report of the new file is opened, and the notice says what it found. */
  function reportUploads(keys: readonly VariantKey[], artifact: Artifact | undefined, before = '', okBefore = true): void {
    setFresh(keys);
    const verdict = worstVerdict(keys.map((key) => artifact?.variants.find((item) => item.key === key)?.inspection?.verdict));
    const text = verdict ? t(`inspectUploaded_${verdict}`) : '';
    if (before === '' && text === '') return;
    setNotice({ text: [before, text].filter((part) => part !== '').join(' '), ok: okBefore && (verdict ?? 'ok') === 'ok' });
  }

  async function upload(key: VariantKey, file: File) {
    try {
      reportUploads([key], await adminApi.upload(id, key, file));
      load();
    } catch {
      setNotice({ text: t('error'), ok: false });
    }
  }

  async function remove(key: VariantKey) {
    await adminApi.removeVariant(id, key);
    load();
  }

  function showPreview(key: VariantKey) {
    navigate(previewPath(id, key));
  }

  /** The permanent link for everybody: externals open by their grant, internal people by their right. */
  async function copyLink() {
    const link = portalUrl(viewerPath(id));
    try {
      await navigator.clipboard.writeText(link);
      setNotice({ text: t('detailLinkCopied', { link }), ok: true });
    } catch {
      setNotice({ text: t('detailLinkManual', { link }), ok: false });
    }
  }

  /** Uploads the files of a Claude export at once; the version comes from each file name. */
  async function uploadExport(files: readonly File[]) {
    const done: VariantKey[] = [];
    const skipped: string[] = [];
    let latest: Artifact | undefined;
    try {
      for (const file of files) {
        const key = variantFromFileName(file.name);
        if (!key) { skipped.push(file.name); continue; }
        latest = await adminApi.upload(id, key, file);
        done.push(key);
      }
    } catch {
      setNotice({ text: t('error'), ok: false });
      load();
      return;
    }
    const parts = [t('detailExportDone', { count: String(done.length), variants: done.map(variantName).join(', ') })];
    if (skipped.length > 0) parts.push(t('detailExportSkipped', { files: skipped.join(', ') }));
    reportUploads(done, latest, parts.join(' '), skipped.length === 0 && done.length > 0);
    load();
  }

  return (
    <main>
      <div className="page-head">
        <button className="btn" onClick={() => navigate('/admin')}>{t('back')}</button>
        <div><span className="eyebrow">{t('adminEyebrow')}</span><h1>{artifact.title}</h1></div>
        <span className="spacer" />
        {!deleted && <button className="btn" onClick={() => { void copyLink(); }}>{t('detailCopyLink')}</button>}
        {access.edit && (
          <button className="btn" onClick={async () => { await adminApi.update(id, { archived: !artifact.archivedAt }); load(); }}>
            {artifact.archivedAt ? t('detailUnarchive') : t('detailArchive')}
          </button>
        )}
        {access.delete && !deleted && (
          <button className="btn danger" onClick={async () => {
            if (!window.confirm(t('detailDeleteConfirm', { title: artifact.title }))) return;
            await adminApi.moveToTrash(id);
            load();
          }}>{t('detailDelete')}</button>
        )}
        {access.delete && deleted && (
          <button className="btn primary" onClick={async () => { await adminApi.restore(id); load(); }}>{t('trashRestore')}</button>
        )}
      </div>
      <p className="small muted">
        {t('detailOwner', { email: artifact.ownerEmail })}
        {' · '}{t(access.owner ? 'detailYouOwner' : access.manageMembers ? 'detailYouAdmin' : access.edit ? 'detailYouEdit' : access.share ? 'detailYouShare' : 'detailYouRead')}
      </p>
      {deleted && artifact.deletedAt && (
        <p className="warnbox">{t('detailDeletedHint', { date: formatDate(language, purgeDate(artifact.deletedAt)), by: artifact.deletedBy ?? '' })}</p>
      )}
      {artifact.archivedAt && <p className="warnbox">{t('detailArchivedHint')}</p>}
      {notice && <p className={notice.ok ? 'notice' : 'warnbox'}>{notice.text}</p>}

      <section className="panel">
        <div className="panel-head"><h2>{t('detailVariants')}</h2></div>
        <p className="small muted">{t('detailVariantsHint')}</p>
        <VariantSlots artifact={artifact} onUpload={upload} onPreview={showPreview} onRemove={remove} canEdit={access.edit} fresh={fresh} />
        {access.edit && <div className="row">
          <label className="btn primary">
            {t('detailExport')}
            <input hidden type="file" multiple accept={ACCEPT}
              onChange={(e) => { const files = Array.from(e.target.files ?? []); e.target.value = ''; void uploadExport(files); }} />
          </label>
          <span className="small muted">{t('detailExportHint')}</span>
        </div>}
      </section>

      {!deleted && (
        <Members artifact={artifact} access={access} senderEmail={senderEmail} admin={isAdmin(me)} onChanged={load} />
      )}

      {!deleted && <section className="panel">
        <div className="panel-head"><h2>{t('inviteSection')}</h2></div>
        {access.share ? <InviteForm onInvite={setInviting} /> : <p className="small muted">{t('inviteNoRight')}</p>}
        <h2>{t('grantsTitle')}</h2>
        {details.grants.length === 0 ? <p className="muted">{t('grantEmpty')}</p> : (
          <div className="tablewrap"><table>
            <thead>
              <tr>
                <th>{t('inviteEmail')}</th><th>{t('extColStatus')}</th><th>{t('grantExpires')}</th>
                <th>{t('grantInvited')}</th><th>{t('grantLastView')}</th><th />
              </tr>
            </thead>
            <tbody>
              {details.grants.map((grant) => (
                <GrantRow key={grant.id} artifactId={id} grant={grant} canShare={access.share} onChanged={load} onInvite={setInviting} />
              ))}
            </tbody>
          </table></div>
        )}
      </section>}

      {access.edit && <form className="panel" onSubmit={save}>
        <div className="panel-head"><h2>{t('detailTexts')}</h2></div>
        <p className="small muted">{t('detailTextsHint')}</p>
        <div className="grid2">
          <label className="field"><span>{t('adminTitleDe')}</span>
            <input required maxLength={200} value={texts.title} onChange={(e) => set('title')(e.target.value)} /></label>
          <label className="field"><span>{t('adminTitleEn')}</span>
            <input maxLength={200} value={texts.titleEn} onChange={(e) => set('titleEn')(e.target.value)} /></label>
          <label className="field"><span>{t('adminDescriptionDe')}</span>
            <textarea rows={2} maxLength={2000} value={texts.description} onChange={(e) => set('description')(e.target.value)} /></label>
          <label className="field"><span>{t('adminDescriptionEn')}</span>
            <textarea rows={2} maxLength={2000} value={texts.descriptionEn} onChange={(e) => set('descriptionEn')(e.target.value)} /></label>
        </div>
        <div className="actions"><button className="btn primary">{t('save')}</button></div>
      </form>}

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

      {inviting && (
        <InviteDialog
          artifact={artifact}
          target={inviting}
          senderEmail={senderEmail}
          onCancel={() => setInviting(null)}
          onDone={(text, ok) => { setInviting(null); setNotice({ text, ok }); load(); }}
        />
      )}
    </main>
  );
}
