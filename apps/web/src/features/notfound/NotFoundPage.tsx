import { FormattedMessage } from 'react-intl';
import { Link } from 'react-router';
import { Mascot } from '../../ui/Mascot';

/** 없는 주소: 도큐리가 놀란 얼굴로 알려 주고 홈으로 돌려보낸다 */
export function NotFoundPage() {
  return (
    <div className="page">
      <div className="empty" role="alert">
        <Mascot mood="error" size={84} />
        <h3><FormattedMessage id="errors.not_found" /></h3>
        <p className="muted"><FormattedMessage id="page.notFound" /></p>
        <p><Link to="/"><FormattedMessage id="item.backHome" /></Link></p>
      </div>
    </div>
  );
}
