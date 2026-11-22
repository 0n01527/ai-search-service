import { FormattedMessage, useIntl } from 'react-intl';
import { IconSearch } from '../../ui/icons';

/** 홈의 자리: 검색창만. 드롭·최근 항목은 Day 13에서 */
export function HomePage() {
  const intl = useIntl();
  return (
    <div className="page">
      <h1 style={{ marginBottom: 18 }}><FormattedMessage id="home.title" /></h1>
      <form className="search" role="search" onSubmit={(e) => e.preventDefault()}>
        <IconSearch />
        <input name="q" aria-label={intl.formatMessage({ id: 'home.placeholder' })} placeholder={intl.formatMessage({ id: 'home.placeholder' })} />
      </form>
    </div>
  );
}
