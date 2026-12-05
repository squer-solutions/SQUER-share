import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { formatDate, useI18n } from '../i18n/index.js';
import { adminApi, peopleApi } from '../lib/api.js';
import { navigate } from '../lib/router.js';
import { usersPath, type UserFilter } from '../lib/routes.js';
import { PAGE_SIZE, reloadSize, useDebounced } from '../lib/search.js';
import { isAdmin, type BulkResult, type ExternalAccess, type Me, type UserKind, type UserPerson, type UsersPage } from '../lib/types.js';
import {
  changeable, domainOf, extendable, initials, removable, revocable, shortName, userKey, type StatusFilter,
} from '../lib/users.js';
import { localized } from '../lib/variants.js';
import { DeletePersonDialog } from './DeletePersonDialog.js';
import { ExpiryDialog, InviteUserDialog, ReinviteDialog } from './UserDialogs.js';
import { UserDetails } from './UserDetails.js';
import { UserMenu, type MenuEntry } from './UserMenu.js';

const KINDS: readonly UserFilter[] = ['all', 'external', 'internal'];
const STATUSES: readonly StatusFilter[] = ['active', 'expired', 'revoked'];

/** The people loaded so far, with the request they answer. */
interface Loaded extends UsersPage {
  key: string;
}

type Dialog =
  | { type: 'invite'; kind: UserKind; email?: string; excluded?: string[] }
  | { type: 'reinvite'; person: UserPerson }
  | { type: 'expiry'; person: UserPerson; grant?: ExternalAccess }
  | { type: 'delete'; person: UserPerson };

interface Notice {
  text: string;
  ok: boolean;
  /** Address whose account could not be deleted; the notice offers to try again. */
  retryDelete?: string;
}

/**
 * Everybody with access, externals and colleagues in one list. The API sends only people of
 * artifacts the signed-in person may see, each with only those artifacts; the menu offers only what
 * the person may do there, and the API checks every action again. Search, kind, status and pages
 * are the API's work as well (S-81): the field asks it when typing pauses, "Mehr laden" fetches the
 * next people.
 */
export function Users({ me, kind }: { me: Me; kind: UserFilter }) {
  const { t, language } = useI18n();
  const [page, setPage] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [more, setMore] = useState<'idle' | 'loading' | 'failed'>('idle');
  const [version, setVersion] = useState(0);
  const [open, setOpen] = useState<string | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<StatusFilter | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);

  const text = useDebounced(search.trim());
  const key = JSON.stringify([kind, text, status]);
  const loaded = page?.key === key ? page : null;
  const shown = loaded?.items ?? [];
  const filtered = text !== '' || status !== null || kind !== 'all';
  // The numbers of the switch stay while the next answer is on its way.
  const counts = page?.counts ?? { all: 0, external: 0, internal: 0 };
  const latest = useRef({ rows: 0 });
  latest.current = { rows: shown.length };

  const load = useCallback(() => setVersion((count) => count + 1), []);
  useEffect(() => {
    let current = true;
    setFailed(false);
    setMore('idle');
    // After a change the people shown are loaded again, as many as there were.
    adminApi.usersPage({ q: text, kind, status: status ?? undefined, limit: reloadSize(latest.current.rows) })
      .then((data) => { if (current) setPage({ ...data, key }); }, () => { if (current) setFailed(true); });
    return () => { current = false; };
    // The key describes kind, search text and status completely.
  }, [key, version]);

  async function loadMore(from: Loaded) {
    if (from.nextCursor === null) return;
    setMore('loading');
    try {
      const next = await adminApi.usersPage({ q: text, kind, status: status ?? undefined, limit: PAGE_SIZE, cursor: from.nextCursor });
      // Dropped when the list was loaded anew in the meantime.
      setPage((now) => (now === from ? { ...next, items: [...from.items, ...next.items], key: from.key } : now));
      setMore('idle');
    } catch {
      setMore('failed');
    }
  }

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

  /**
   * Deletes an external person for good (admins only, S-82). The grants go first; when the account
   * could not be deleted afterwards, the person is gone from the list all the same, so the notice
   * keeps the address and offers to try again.
   */
  async function deletePerson(email: string) {
    try {
      const result = await peopleApi.deletePerson(email);
      if (result.account === 'failed') {
        setNotice({ text: t('usersDeleteAccountFailed', { email, count: result.removedGrants }), ok: false, retryDelete: email });
      } else {
        setNotice({ text: t(result.account === 'removed' ? 'usersDone_deleted' : 'usersDone_deletedNoAccount', { email, count: result.removedGrants }), ok: true });
      }
      load();
    } catch {
      fail();
    }
    setDialog(null);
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
    if (isAdmin(me)) list.push({ label: t('usersMenuDelete'), danger: true, run: () => setDialog({ type: 'delete', person }) });
    return list;
  }

  function statusTag(person: UserPerson) {
    // An internal entry without a SQUER address has no access; the mark next to the address says so.
    if (person.notInternal) return <span className="muted">{t('none')}</span>;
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
      {notice && (
        <p className={`${notice.ok ? 'notice' : 'warnbox'} notice-row`} role="status">
          <span>{notice.text}</span>
          {notice.retryDelete !== undefined && (
            <button type="button" className="btn" onClick={() => { void deletePerson(notice.retryDelete ?? ''); }}>{t('usersDeleteRetry')}</button>
          )}
        </p>
      )}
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
        {!failed && !loaded && <p className="muted pad">{t(text === '' ? 'loading' : 'searchLoading')}</p>}
        {!failed && loaded?.total === 0 && <p className="muted pad">{t(filtered ? 'usersNoMatch' : 'usersEmpty')}</p>}
        {!failed && shown.length > 0 && (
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
                        <span className="person-inner">
                          <span className={`avatar ${person.kind}`} aria-hidden="true">{initials(person.email)}</span>
                          <span className="person-name">
                            <button className="textlink strong" onClick={() => setOpen(open === key ? null : key)} aria-expanded={open === key}>
                              {person.email}
                            </button>
                            {person.kind === 'external' && <span className="small muted">{domainOf(person.email)}</span>}
                            {person.notInternal && <span className="tag expired" title={t('usersNotInternalHint')}>{t('usersNotInternal')}</span>}
                          </span>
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
        {!failed && loaded && loaded.nextCursor !== null && (
          <div className="pager">
            <span className="small muted">{t('listShown', { shown: shown.length, total: loaded.total })}</span>
            <button type="button" className="btn" disabled={more === 'loading'} onClick={() => { void loadMore(loaded); }}>
              {t(more === 'loading' ? 'loading' : 'listMore')}
            </button>
            {more === 'failed' && <span className="error small" role="alert">{t('error')}</span>}
          </div>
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
      {dialog?.type === 'delete' && (
        <DeletePersonDialog person={dialog.person} onCancel={() => setDialog(null)} onDelete={() => deletePerson(dialog.person.email)} />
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
