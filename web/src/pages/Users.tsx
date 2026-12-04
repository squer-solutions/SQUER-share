import { Fragment, useCallback, useEffect, useState } from 'react';
import { formatDate, useI18n } from '../i18n/index.js';
import { adminApi, peopleApi } from '../lib/api.js';
import { navigate } from '../lib/router.js';
import { usersPath, type UserFilter } from '../lib/routes.js';
import type { BulkResult, ExternalAccess, Me, UserKind, UserPerson } from '../lib/types.js';
import {
  changeable, countUsers, domainOf, extendable, filterUsers, initials, removable, revocable, shortName, userKey, type StatusFilter,
} from '../lib/users.js';
import { localized } from '../lib/variants.js';
import { ExpiryDialog, InviteUserDialog, ReinviteDialog } from './UserDialogs.js';
import { UserDetails } from './UserDetails.js';
import { UserMenu, type MenuEntry } from './UserMenu.js';

const KINDS: readonly UserFilter[] = ['all', 'external', 'internal'];
const STATUSES: readonly StatusFilter[] = ['active', 'expired', 'revoked'];

type Dialog =
  | { type: 'invite'; kind: UserKind; email?: string; excluded?: string[] }
  | { type: 'reinvite'; person: UserPerson }
  | { type: 'expiry'; person: UserPerson; grant?: ExternalAccess };

/**
 * Everybody with access, externals and colleagues in one list. The API sends only people of
 * artifacts the signed-in person may see, each with only those artifacts; the menu offers only what
 * the person may do there, and the API checks every action again.
 */
export function Users({ me, kind }: { me: Me; kind: UserFilter }) {
  const { t, language } = useI18n();
  const [items, setItems] = useState<UserPerson[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<StatusFilter | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [notice, setNotice] = useState<{ text: string; ok: boolean } | null>(null);

  const load = useCallback(() => {
    adminApi.users().then((next) => { setItems(next); setFailed(false); }, () => setFailed(true));
  }, []);
  useEffect(load, [load]);

  const counts = countUsers(items ?? []);
  const shown = filterUsers(items ?? [], { kind, search, status });
  const fail = () => setNotice({ text: t('error'), ok: false });

  /** Runs an action on all artifacts of a person and says how many were changed and how many were not allowed. */
  async function bulk(action: () => Promise<BulkResult>, done: (result: BulkResult) => string) {
    try {
      const result = await action();
      const rest = result.skipped > 0 ? t('usersSkipped', { skipped: result.skipped }) : '';
      setNotice({ text: `${done(result)}${rest}`, ok: true });
      load();
    } catch {
      fail();
    }
  }

  function revokeAll(person: UserPerson) {
    const count = revocable(person).length;
    const others = person.grants.filter((item) => item.status !== 'revoked').length - count;
    const rest = others > 0 ? t('usersRevokeAllRest', { skipped: others }) : '';
    if (!window.confirm(`${t('usersRevokeAllConfirm', { email: person.email, count })}${rest}`)) return;
    void bulk(() => peopleApi.revokeAll(person.email), (result) => t('usersDone_revoked', { count: result.changed }));
  }

  function removeAll(person: UserPerson) {
    if (!window.confirm(t('usersRemoveAllConfirm', { email: person.email, count: removable(person).length }))) return;
    void bulk(() => peopleApi.removeMember(person.email), (result) => t('usersDone_removed', { count: result.changed }));
  }

  function extend(person: UserPerson, days: 30 | 90) {
    void bulk(() => peopleApi.extend(person.email, days), (result) => t('usersDone_extended', { count: result.changed, days }));
  }

  async function saveExpiry(target: Extract<Dialog, { type: 'expiry' }>, expiresAt: string | null) {
    const { person, grant } = target;
    setDialog(null);
    if (grant) {
      await bulk(
        async () => { await adminApi.changeExpiry(grant.artifactId, grant.grantId, expiresAt); return { changed: 1, skipped: 0 }; },
        (result) => t('usersDone_expiry', { count: result.changed }),
      );
      return;
    }
    await bulk(() => peopleApi.changeExpiry(person.email, expiresAt), (result) => t('usersDone_expiry', { count: result.changed }));
  }

  function entries(person: UserPerson): MenuEntry[] {
    const key = userKey(person);
    const list: MenuEntry[] = [
      { label: open === key ? t('usersMenuHide') : t('usersMenuDetails'), run: () => setOpen(open === key ? null : key) },
    ];
    if (person.kind === 'internal') {
      list.push({ label: t('usersMenuShareMore'), run: () => setDialog({ type: 'invite', kind: 'internal', email: person.email }) });
      if (removable(person).length > 0) {
        list.push({ label: t('usersMenuRemoveAll', { count: removable(person).length }), danger: true, run: () => removeAll(person) });
      }
      return list;
    }
    const active = person.grants.filter((item) => item.status === 'active').map((item) => item.artifactId);
    list.push({ label: t('usersMenuShareMore'), run: () => setDialog({ type: 'invite', kind: 'external', email: person.email, excluded: active }) });
    if (changeable(person).some((item) => !item.archived && !item.deleted)) {
      list.push({ label: t('grantInviteAgain'), run: () => setDialog({ type: 'reinvite', person }) });
    }
    if (changeable(person).length > 0) {
      list.push({ label: t('usersMenuExpiryAll', { count: changeable(person).length }), run: () => setDialog({ type: 'expiry', person }) });
    }
    if (extendable(person).length > 0) {
      list.push({ label: t('usersMenuExtend', { days: 30 }), run: () => extend(person, 30) });
      list.push({ label: t('usersMenuExtend', { days: 90 }), run: () => extend(person, 90) });
    }
    if (revocable(person).length > 0) {
      list.push({ label: t('usersMenuRevokeAll', { count: revocable(person).length }), danger: true, run: () => revokeAll(person) });
    }
    return list;
  }

  function statusTag(person: UserPerson) {
    if (person.status === 'expiring' && person.expiresSoonAt) {
      return <span className="tag expiring">{t('usersStatusExpiring', { date: formatDate(language, person.expiresSoonAt) })}</span>;
    }
    const plain = person.status === 'expiring' ? 'active' : person.status;
    return <span className={`tag ${plain}`}>{t(`grantStatus_${plain}`)}</span>;
  }

  return (
    <main className="users-page">
      <div className="page-head">
        <h1>{t('usersTitle')}</h1>
        <span className="spacer" />
        <button className="fab" title={t('extInvite')} aria-label={t('extInvite')}
          onClick={() => setDialog({ type: 'invite', kind: kind === 'internal' ? 'internal' : 'external' })}>+</button>
      </div>
      {notice && <p className={notice.ok ? 'notice' : 'warnbox'} role="status">{notice.text}</p>}
      <section className="panel flush">
        <div className="listbar">
          <span className="seg">
            {KINDS.map((item) => (
              <button key={item} className={kind === item ? 'on' : ''} aria-pressed={kind === item} onClick={() => navigate(usersPath(item))}>
                {t(`usersKind_${item}`)} {counts[item]}
              </button>
            ))}
          </span>
          <input type="search" className="listbar-search" placeholder={t('usersSearch')} aria-label={t('usersSearch')}
            value={search} onChange={(e) => setSearch(e.target.value)} />
          <span className="spacer" />
          <span className="seg" role="group" aria-label={t('extColStatus')}>
            {STATUSES.map((item) => (
              <button key={item} className={status === item ? 'on' : ''} aria-pressed={status === item}
                onClick={() => setStatus(status === item ? null : item)}>{t(`usersFilter_${item}`)}</button>
            ))}
          </span>
        </div>
        {failed && <p className="error pad">{t('error')}</p>}
        {!failed && !items && <p className="muted pad">{t('loading')}</p>}
        {items?.length === 0 && <p className="muted pad">{t('usersEmpty')}</p>}
        {items && items.length > 0 && shown.length === 0 && <p className="muted pad">{t('usersNoMatch')}</p>}
        {shown.length > 0 && (
          <table className="cardable users">
            <thead>
              <tr>
                <th>{t('membersColPerson')}</th><th>{t('usersColType')}</th><th>{t('adminTitle')}</th>
                <th>{t('usersColSharedBy')}</th><th>{t('grantLastView')}</th><th>{t('extColStatus')}</th><th />
              </tr>
            </thead>
            <tbody>
              {shown.map((person) => {
                const key = userKey(person);
                return (
                  <Fragment key={key}>
                    <tr className={open === key ? 'person on' : 'person'}>
                      <td className="person-cell">
                        <span className={`avatar ${person.kind}`} aria-hidden="true">{initials(person.email)}</span>
                        <span className="person-name">
                          <button className="textlink strong" onClick={() => setOpen(open === key ? null : key)} aria-expanded={open === key}>
                            {person.email}
                          </button>
                          {person.kind === 'external' && <span className="small muted">{domainOf(person.email)}</span>}
                        </span>
                      </td>
                      <td data-label={t('usersColType')}><span className={`pill ${person.kind}`}>{t(`usersType_${person.kind}`)}</span></td>
                      <td data-label={t('adminTitle')}>{person.artifactCount}</td>
                      <td data-label={t('usersColSharedBy')} title={person.sharedBy.join(', ')}>
                        {person.sharedBy.length > 0 ? person.sharedBy.map(shortName).join(', ') : t('none')}
                      </td>
                      <td data-label={t('grantLastView')}>
                        {person.kind === 'internal' ? t('none') : person.lastViewAt ? formatDate(language, person.lastViewAt) : t('never')}
                      </td>
                      <td data-label={t('extColStatus')}>{statusTag(person)}</td>
                      <td className="menu-cell">
                        <UserMenu label={t('usersMenu', { email: person.email })} open={menu === key}
                          onToggle={(next) => setMenu(next ? key : null)} entries={entries(person)} />
                      </td>
                    </tr>
                    {open === key && (
                      <tr className="sub">
                        <td colSpan={7}>
                          <UserDetails person={person} onChanged={load} onFailed={fail}
                            onChangeExpiry={(grant) => setDialog({ type: 'expiry', person, grant })} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        )}
      </section>
      {dialog?.type === 'invite' && (
        <InviteUserDialog kind={dialog.kind} email={dialog.email} excluded={dialog.excluded} senderEmail={me.email}
          onCancel={() => setDialog(null)}
          onDone={(text, ok) => { setDialog(null); setNotice({ text, ok }); load(); }} />
      )}
      {dialog?.type === 'reinvite' && (
        <ReinviteDialog person={dialog.person} senderEmail={me.email} onCancel={() => setDialog(null)}
          onDone={(text, ok) => { setDialog(null); setNotice({ text, ok }); load(); }} />
      )}
      {dialog?.type === 'expiry' && (
        <ExpiryDialog
          title={dialog.grant
            ? t('usersExpiryTitleOne', { title: localized(language, dialog.grant.artifactTitle, dialog.grant.artifactTitleEn) })
            : t('usersExpiryTitleAll', { email: dialog.person.email, count: changeable(dialog.person).length })}
          hint={dialog.grant ? undefined : t('usersExpiryHint')}
          onCancel={() => setDialog(null)}
          onSave={(expiresAt) => saveExpiry(dialog, expiresAt)} />
      )}
    </main>
  );
}
