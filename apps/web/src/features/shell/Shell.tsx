import { NavLink, Outlet, Navigate, useNavigate } from 'react-router';
import { FormattedMessage, useIntl } from 'react-intl';
import { useAuthActions, useMe } from '../auth/session';
import { BrandMark, IconLibrary, IconLogout, IconPlus, IconSearch, IconSettings, IconUniverse } from '../../ui/icons';
import { useToast } from '../../ui/Toast';
import { useErrorText } from '../../i18n/errors';
import { IngestProvider } from '../ingest/IngestProvider';
import { QuotaGauge } from './QuotaGauge';

const NAV = [
  { to: '/', id: 'nav.home', Icon: IconSearch, end: true },
  { to: '/library', id: 'nav.library', Icon: IconLibrary },
  { to: '/universe', id: 'nav.universe', Icon: IconUniverse },
  { to: '/settings', id: 'nav.settings', Icon: IconSettings },
] as const;

/** 앱 골격: 데스크톱 레일, 태블릿 아이콘 레일, 모바일 하단 탭 (10장) */
export function Shell() {
  const me = useMe();
  const intl = useIntl();
  const { logout } = useAuthActions();
  const nav = useNavigate();
  const toast = useToast();
  const errText = useErrorText();
  if (me.isPending) return <p className="page muted"><FormattedMessage id="common.loading" /></p>;
  if (!me.data) return <Navigate to="/login" replace />;
  const u = me.data;
  const doLogout = () => logout.mutate(undefined, { onSuccess: () => nav('/login', { replace: true }), onError: (e) => toast(errText(e)) });
  const label = (id: string) => intl.formatMessage({ id });

  return (
    <IngestProvider>
    <div className="app">
      <aside className="rail">
        <div className="brand">
          <BrandMark />
          <div><b><FormattedMessage id="app.name" /></b><small><FormattedMessage id="app.tagline" /></small></div>
        </div>
        <nav className="nav" aria-label={label('nav.main')}>
          {NAV.map(({ to, id, Icon, ...rest }) => (
            <NavLink key={to} to={to} end={'end' in rest} title={label(id)}>
              <Icon /><span className="label">{label(id)}</span>
            </NavLink>
          ))}
        </nav>
        <div className="spacer" />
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
          <div className="row"><BrandMark /><b><FormattedMessage id="app.name" /></b></div>
          <button className="btn ghost" onClick={doLogout} title={label('shell.logout')}><IconLogout /><span className="sr"><FormattedMessage id="shell.logout" /></span></button>
        </div>
        <Outlet />
      </main>
      <nav className="tabbar" aria-label={label('nav.main')}>
        {NAV.slice(0, 2).map(({ to, id, Icon, ...rest }) => (
          <NavLink key={to} to={to} end={'end' in rest}><Icon /><span className="tl">{label(id)}</span></NavLink>
        ))}
        <button className="add" type="button" onClick={() => nav('/?add=1')}><i><IconPlus /></i><span className="tl" style={{ color: 'var(--ink-3)' }}>{label('nav.add')}</span></button>
        {NAV.slice(2).map(({ to, id, Icon }) => (
          <NavLink key={to} to={to}><Icon /><span className="tl">{label(id)}</span></NavLink>
        ))}
      </nav>
    </div>
    </IngestProvider>
  );
}
