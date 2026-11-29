import { useQuery } from '@tanstack/react-query';
import { FormattedMessage, useIntl } from 'react-intl';
import { useContainer } from '../../providers';

const mb = (b: number) => Math.round(b / 1024 / 1024);

/** 레일의 저장 공간 게이지 (NFR-05: 한도 사용률과 추가 비용 0원) */
export function QuotaGauge() {
  const { api } = useContainer();
  const intl = useIntl();
  const u = useQuery({ queryKey: ['usage'], queryFn: () => api.usage(), staleTime: 30_000 });
  if (!u.data) return null;
  const ratio = Math.min(1, u.data.bytes / u.data.storageCap);
  return (
    <div className="quota" aria-label={intl.formatMessage({ id: 'shell.quota.title' })}>
      <div className="row" style={{ justifyContent: 'space-between' }}><span><FormattedMessage id="shell.quota.title" /></span><strong>{mb(u.data.bytes)}MB</strong></div>
      <div className="bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(ratio * 100)}><i style={{ width: `${Math.max(2, ratio * 100)}%` }} /></div>
      <span><FormattedMessage id="shell.quota.cap" values={{ cap: `${mb(u.data.storageCap)}MB`, percent: ratio }} /><br /><FormattedMessage id="shell.quota.zero" /></span>
    </div>
  );
}
