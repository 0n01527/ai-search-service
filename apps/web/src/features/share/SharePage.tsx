import { useQuery } from '@tanstack/react-query';
import { FormattedDate, FormattedMessage } from 'react-intl';
import { Link, useParams } from 'react-router';
import { useContainer } from '../../providers';
import { ApiError } from '../../api/client';
import { useErrorText } from '../../i18n/errors';
import { BrandMark } from '../../ui/icons';
import './share.css';

/**
 * 공유 링크로 연 화면 (FR-26, 로그인 없이). Day 33: 무엇을 누가 공유했는지와 거절 사유.
 * 범위 안 열람·검색은 Day 34 (OpenShare).
 */
export function SharePage() {
  const { token = '' } = useParams();
  const { api } = useContainer();
  const errText = useErrorText();
  const share = useQuery({ queryKey: ['share', token], queryFn: () => api.shares.open(token), retry: false });
  const code = share.error instanceof ApiError ? share.error.code : null;

  return (
    <div className="guest">
      <header className="guest-top">
        <Link to="/" className="row guest-brand"><BrandMark /><b><FormattedMessage id="app.name" /></b></Link>
        <span className="chip"><FormattedMessage id="share.guest.readonly" /></span>
      </header>
      <main className="guest-main">
        {share.isPending && <p className="muted" role="status"><FormattedMessage id="common.loading" /></p>}
        {share.isError && (
          <div className="empty" role="alert">
            <h1>{code === 'SHARE_LOGIN_REQUIRED' ? <FormattedMessage id="share.guest.loginTitle" /> : errText(share.error)}</h1>
            {code === 'SHARE_LOGIN_REQUIRED' && (
              <>
                <p><FormattedMessage id="share.guest.loginBody" /></p>
                <Link className="btn primary" to={`/login?next=${encodeURIComponent(`/s/${token}`)}`}><FormattedMessage id="auth.submit.login" /></Link>
              </>
            )}
            {(code === 'SHARE_EXPIRED' || code === 'SHARE_REVOKED' || code === 'not_found') && <p><FormattedMessage id="share.guest.askOwner" /></p>}
          </div>
        )}
        {share.data && (
          <section aria-labelledby="share-title">
            <p className="muted guest-kicker">
              <FormattedMessage id="share.guest.from" values={{ name: share.data.ownerName }} />
              {share.data.expiresAt && <> · <FormattedMessage id="share.until" values={{ date: <FormattedDate value={share.data.expiresAt} month="short" day="numeric" /> }} /></>}
            </p>
            <h1 id="share-title">{share.data.title}</h1>
            <p className="muted"><FormattedMessage id={share.data.scope === 'category' ? 'share.guest.categoryLead' : 'share.guest.itemLead'} /></p>
          </section>
        )}
      </main>
    </div>
  );
}
