import { FormattedMessage } from 'react-intl';
import { useMe } from '../auth/session';
import { AccountBox } from './AccountBox';
import { AdminBox } from './AdminBox';
import { AiBox } from './AiBox';
import { QueueBox } from './QueueBox';
import { ShareBox } from './ShareBox';
import { UsageBox } from './UsageBox';
import { ExportBox } from '../export/ExportBox';
import { RestoreBox } from '../export/RestoreBox';

/** 설정 · 사용량: 계정, AI 처리 방식, 사용량, 대기열, 공유 링크, (소유자) 관리 */
export function SettingsPage() {
  const me = useMe();
  const u = me.data;
  if (!u) return null;
  return (
    <div className="page">
      <h1><FormattedMessage id="nav.settings" /></h1>
      <div className="settings">
        <AccountBox />
        <AiBox />
        <UsageBox />
        <QueueBox />
        <ShareBox />
        <ExportBox />
        <RestoreBox />
        {u.role === 'owner' && <AdminBox />}
      </div>
    </div>
  );
}
