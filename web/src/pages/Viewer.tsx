import { useEffect, useState } from 'react';
import { useI18n } from '../i18n/index.js';
import { guestApi } from '../lib/api.js';
import { navigate } from '../lib/router.js';
import type { OpenedArtifact } from '../lib/types.js';
import { Frame } from './Frame.js';

export function Viewer({ id }: { id: string }) {
  const { t } = useI18n();
  const [opened, setOpened] = useState<OpenedArtifact | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    guestApi.open(id).then(setOpened, () => setFailed(true));
  }, [id]);

  return (
    <main className="wide">
      <div className="toolbar">
        <button onClick={() => navigate('/')}>{t('back')}</button>
        {opened && <h1 className="inline">{opened.title}</h1>}
        {opened && <a className="button" href={opened.contentUrl} target="_blank" rel="noreferrer noopener">{t('openNewTab')}</a>}
      </div>
      {failed && <p className="error">{t('notAvailable')}</p>}
      {!failed && !opened && <p className="muted">{t('loading')}</p>}
      {opened && <Frame url={opened.contentUrl} contentType={opened.contentType} title={opened.title} />}
    </main>
  );
}
