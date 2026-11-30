import { useEffect, useRef, useState } from 'react';
import { FormattedMessage, useIntl } from 'react-intl';
import { useNavigate, useSearchParams } from 'react-router';
import { useContainer } from '../../providers';
import { useIngest } from '../ingest/IngestProvider';
import { useToast } from '../../ui/Toast';
import { cacheSharedInbox, sourcesFromShare } from './shared';
import { Mascot } from '../../ui/Mascot';

/** /share: 안드로이드에서 공유한 파일·링크를 받아 바로 넣고 홈(처리 상황)으로 */
export function SharedPage() {
  const { sharedInbox } = useContainer();
  const q = useIngest();
  const nav = useNavigate();
  const toast = useToast();
  const intl = useIntl();
  const [params] = useSearchParams();
  const [state, setState] = useState<'loading' | 'empty' | 'nosw' | 'error'>('loading');
  const once = useRef(false);

  useEffect(() => {
    if (once.current) return;
    once.current = true;
    const err = params.get('error');
    if (err) { setState(err === 'nosw' ? 'nosw' : 'error'); return; }
    void (async () => {
      try {
        const p = await (sharedInbox ?? cacheSharedInbox()).take();
        const sources = p ? sourcesFromShare(p) : [];
        if (!sources.length) { setState('empty'); return; }
        q.add(sources);
        toast(intl.formatMessage({ id: 'shared.added' }, { n: sources.length }), 'done');
        void nav('/', { replace: true });
      } catch {
        setState('error');
      }
    })();
  }, [params, sharedInbox, q, nav, toast, intl]);

  return (
    <div className="page">
      <h1><FormattedMessage id="shared.title" /></h1>
      {state === 'loading' && <p className="muted" role="status"><FormattedMessage id="shared.loading" /></p>}
      {state !== 'loading' && (
        <div className="empty" role="status"><Mascot mood="idle" size={84} />
          <p><FormattedMessage id={`shared.${state}`} /></p>
          <p><button type="button" className="btn primary" onClick={() => nav('/?add=1')}><FormattedMessage id="shared.addInstead" /></button></p>
        </div>
      )}
    </div>
  );
}
