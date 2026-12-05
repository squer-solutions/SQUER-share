import type { KeyboardEvent, ReactNode } from 'react';
import { Icon } from '../components/Icon.js';
import { Menu, type MenuItem } from '../components/Menu.js';
import { formatDate, useI18n } from '../i18n/index.js';
import { artifactPath, displayName, fileKind, statusOf } from '../lib/places.js';
import { navigate } from '../lib/router.js';
import { textMatches } from '../lib/search.js';
import type { ArtifactHit, ArtifactSummary, FolderView } from '../lib/types.js';
import { localized } from '../lib/variants.js';
import { VerdictTag } from './InspectionReport.js';
import { VariantTags } from './VariantTags.js';

interface Props {
  /** The artifacts as the API returned them: already searched, sorted and cut. */
  items: readonly ArtifactHit[];
  /** Subfolders of the level shown; always listed above the artifacts. */
  folders: readonly FolderView[];
  /** The search text the items answer; narrows the folders by name here. */
  query: string;
  /** Given while searching: the place of a hit, shown below its title. */
  placeOf?: ((item: ArtifactHit) => string) | undefined;
  empty: string;
  onOpenFolder(folder: FolderView): void;
  artifactMenu(item: ArtifactSummary): MenuItem[];
  folderMenu(folder: FolderView): MenuItem[];
}

const STATUS_TAG = { active: 'active', inactive: 'expired', draft: '', trash: 'revoked' } as const;

function Row({ onOpen, label, children }: { onOpen(): void; label: string; children: ReactNode }) {
  const onKey = (event: KeyboardEvent) => {
    if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); onOpen(); }
  };
  return <div className="arow" role="link" tabIndex={0} aria-label={label} onClick={onOpen} onKeyDown={onKey}>{children}</div>;
}

/**
 * The rows of the artifact list: a table on wide screens, cards on phones (styles/app.css). A click
 * on an artifact opens its preview, a click on a folder goes into it.
 */
export function ArtifactRows({ items, folders, query, placeOf, empty, onOpenFolder, artifactMenu, folderMenu }: Props) {
  const { t, language } = useI18n();
  const shownFolders = folders.filter((folder) => textMatches(query, folder.name)).sort((a, b) => a.name.localeCompare(b.name));

  if (shownFolders.length === 0 && items.length === 0) return <p className="muted pad">{query === '' ? empty : t('listNoMatch')}</p>;

  return (
    <div className="alist">
      <div className="arow head" aria-hidden="true">
        <span>{t('colName')}</span><span>{t('adminColVariants')}</span><span>{t('colShared')}</span>
        <span className="num">{t('adminColViews')}</span><span>{t('adminColUpdated')}</span><span>{t('colStatus')}</span><span />
      </div>
      {shownFolders.map((folder) => (
        <Row key={folder.id} label={folder.name} onOpen={() => onOpenFolder(folder)}>
          <div className="acell name">
            <span className="ico folder"><Icon name="folder" /></span>
            <span><strong>{folder.name}</strong><span className="sub-t">{t('folderInfo', { count: folder.artifacts })}</span></span>
          </div>
          <span className="acell filler" /><span className="acell filler" /><span className="acell filler" />
          <span className="acell filler" /><span className="acell filler" />
          <div className="acell more"><Menu label={t('menuMore')} items={folderMenu(folder)}><Icon name="dots" /></Menu></div>
        </Row>
      ))}
      {items.map((item) => {
        const status = statusOf(item, item.grants);
        const kind = fileKind(item.variants[0]?.contentType);
        const title = localized(language, item.title, item.titleEn);
        return (
          <Row key={item.id} label={title} onOpen={() => navigate(artifactPath(item.id))}>
            <div className="acell name">
              <span className={`ico ${kind}`}><Icon name={kind} /></span>
              <span>
                <strong>{title}</strong>
                <span className="sub-t">{displayName(item.createdBy)}</span>
                {placeOf && <span className="sub-t hit-place"><Icon name="folder" size={12} />{placeOf(item)}</span>}
              </span>
            </div>
            <div className="acell" data-label={t('adminColVariants')}>
              {item.variants.length > 0 ? <VariantTags variants={item.variants.map((variant) => variant.key)} /> : <span className="muted">{t('none')}</span>}
              {/* The worst verdict of the inspection among the versions (S-32); nothing when none was inspected. */}
              {item.verdict && <>{' '}<VerdictTag verdict={item.verdict} /></>}
            </div>
            <div className="acell" data-label={t('colShared')}>
              <span className="tags">
                {item.activeGrants > 0 && <span className="pill ok">{t('sharedExternal', { count: item.activeGrants })}</span>}
                {item.members.length > 0 && <span className="pill int">{t('sharedInternal', { count: item.members.length })}</span>}
                {item.activeGrants === 0 && item.members.length === 0 && <span className="muted">{t('none')}</span>}
              </span>
            </div>
            <div className="acell num" data-label={t('adminColViews')}>{item.views}</div>
            <div className="acell" data-label={t('adminColUpdated')}>{formatDate(language, item.updatedAt)}</div>
            <div className="acell" data-label={t('colStatus')}><span className={`tag ${STATUS_TAG[status]}`}>{t(`status_${status}`)}</span></div>
            <div className="acell more"><Menu label={t('menuMore')} items={artifactMenu(item)}><Icon name="dots" /></Menu></div>
          </Row>
        );
      })}
    </div>
  );
}
