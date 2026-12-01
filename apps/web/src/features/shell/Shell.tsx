import { Link, NavLink, Outlet, Navigate, useNavigate } from 'react-router';
import { FormattedMessage, useIntl } from 'react-intl';
import { useAuthActions, useMe } from '../auth/session';
import { BrandMark, IconBoard, IconCard, IconLibrary, IconLogout, IconChat, IconCode, IconMap, IconPen, IconPlus, IconPosting, IconSearch, IconSettings, IconAcorn } from '../../ui/icons';
import { useToast } from '../../ui/Toast';
import { useErrorText } from '../../i18n/errors';
import { IngestProvider } from '../ingest/IngestProvider';
import { QuotaGauge } from './QuotaGauge';
import { Mascot } from '../../ui/Mascot';

/** 취업 준비 흐름 순서: 공고 → 경험 → 지원 현황 → 역량 지도. 자료함은 넣은 자료 전체, 도토리 창고는 쌓인 준비를 볼 때 */
const NAV = [
  { to: '/', id: 'nav.home', Icon: IconSearch, end: true },
  { to: '/postings', id: 'nav.postings', Icon: IconPosting },
  { to: '/experiences', id: 'nav.experiences', Icon: IconCard },
  { to: '/essay', id: 'nav.essay', Icon: IconPen },
  { to: '/practice', id: 'nav.practice', Icon: IconChat },
  { to: '/prep', id: 'nav.prep', Icon: IconCode },
  { to: '/board', id: 'nav.board', Icon: IconBoard },
  { to: '/map', id: 'nav.map', Icon: IconMap },
  { to: '/library', id: 'nav.library', Icon: IconLibrary },
  { to: '/storage', id: 'nav.storage', Icon: IconAcorn },
  { to: '/settings', id: 'nav.settings', Icon: IconSettings },
] as const;
/** 모바일 하단 탭: 가운데 추가 버튼 양옆에 둘씩 */
const TABS = ['/', '/postings', '/experiences', '/board'];

/** 앱 골격: 데스크톱 레일, 태블릿 아이콘 레일, 모바일 하단 탭 (10장) */
export function Shell() {
  const me = useMe();
  const intl = useIntl();
  const { logout } = useAuthActions();
  const nav = useNavigate();
  const toast = useToast();
  const errText = useErrorText();
  if (me.isPending) return <p className="page muted"><FormattedMessage id="common.loading" /></p>;
  if (!me.data) return <Navigate to="/welcome" replace />;
  const u = me.data;
  const doLogout = () => logout.mutate(undefined, { onSuccess: () => nav('/welcome', { replace: true }), onError: (e) => toast(errText(e), 'error') });
  const label = (id: string) => intl.formatMessage({ id });

  return (
    <IngestProvider>
    <div className="app">
      <aside className="rail">
        {/* 로고를 누르면 찾기 처음 화면으로 */}
        <Link className="brand" to="/" aria-label={label('nav.toHome')}>
          <BrandMark />
          <div><b><FormattedMessage id="app.name" /></b><small><FormattedMessage id="app.tagline" /></small></div>
        </Link>
        <nav className="nav" aria-label={label('nav.main')}>
          {NAV.map(({ to, id, Icon, ...rest }) => (
            <NavLink key={to} to={to} end={'end' in rest} title={label(id)}>
              <Icon /><span className="label">{label(id)}</span>
            </NavLink>
          ))}
        </nav>
        <div className="spacer" />
        <Mascot mood="idle" size={64} className="dk-peek" />
        <QuotaGauge />
        <div className="me">
          <span className="avatar" aria-hidden="true">{u.displayName.slice(0, 1)}</span>
          <div><b>{u.displayName}</b><br /><small><FormattedMessage id={`shell.role.${u.role}`} /></small></div>
          <button className="btn ghost" style={{ marginLeft: 'auto', padding: 6 }} onClick={doLogout} title={label('shell.logout')}>
            <IconLogout /><span className="sr"><FormattedMessage id="shell.logout" /></span>
          </button>
        </div>
      </aside>
      <main>
        <div className="mobile-top">
          <Link className="row brand-mini" to="/" aria-label={label('nav.toHome')}><BrandMark /><b><FormattedMessage id="app.name" /></b></Link>
          <nav className="row mobile-more" aria-label={label('nav.more')}>
            {NAV.filter((n) => !TABS.includes(n.to)).map(({ to, id, Icon }) => (
              <NavLink key={to} to={to} className="btn ghost" title={label(id)}><Icon /><span className="sr">{label(id)}</span></NavLink>
            ))}
            <button className="btn ghost" onClick={doLogout} title={label('shell.logout')}><IconLogout /><span className="sr"><FormattedMessage id="shell.logout" /></span></button>
          </nav>
        </div>
        <Outlet />
      </main>
      <nav className="tabbar" aria-label={label('nav.main')}>
        {NAV.filter((n) => TABS.slice(0, 2).includes(n.to)).map(({ to, id, Icon, ...rest }) => (
          <NavLink key={to} to={to} end={'end' in rest}><Icon /><span className="tl">{label(id)}</span></NavLink>
        ))}
        <button className="add" type="button" onClick={() => nav('/?add=1')}><i><IconPlus /></i><span className="tl" style={{ color: 'var(--ink-3)' }}>{label('nav.add')}</span></button>
        {NAV.filter((n) => TABS.slice(2).includes(n.to)).map(({ to, id, Icon }) => (
          <NavLink key={to} to={to}><Icon /><span className="tl">{label(id)}</span></NavLink>
        ))}
      </nav>
    </div>
    </IngestProvider>
  );
}
