import { FormattedMessage } from 'react-intl';

export function Soon({ titleId }: { titleId: string }) {
  return (
    <div className="page">
      <h1><FormattedMessage id={titleId} /></h1>
      <p className="muted"><FormattedMessage id="page.soon" /></p>
    </div>
  );
}
