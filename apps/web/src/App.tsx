import { createBrowserRouter, createHashRouter, createMemoryRouter, RouterProvider } from 'react-router';
import type { RouteObject } from 'react-router';
import type { SupportedLocale } from '@dmi/i18n';
import { Providers } from './providers';
import type { Container } from './container';
import { I18n } from './i18n/I18n';
import { ToastProvider } from './ui/Toast';
import { AuthPage } from './features/auth/AuthPage';
import { Shell } from './features/shell/Shell';
import { HomePage } from './features/home/HomePage';
import { WelcomePage } from './features/home/WelcomePage';
import { Soon } from './features/placeholder/Soon';
import { SettingsPage } from './features/settings/SettingsPage';
import { SearchPage } from './features/search/SearchPage';
import { ItemPage } from './features/item/ItemPage';
import { TrashPage } from './features/item/TrashPage';
import { LibraryPage } from './features/library/LibraryPage';
import { UniversePage } from './features/universe/UniversePage';
import { SharedPage } from './features/pwa/SharedPage';
import { PostingsPage } from './features/career/PostingsPage';
import { PostingPage } from './features/career/PostingPage';
import { ExperiencesPage } from './features/career/ExperiencesPage';
import { ExperiencePage } from './features/career/ExperiencePage';
import { InterviewPage } from './features/career/InterviewPage';
import { BoardPage } from './features/career/BoardPage';
import { MapPage } from './features/career/MapPage';
import { EssayPage } from './features/career/EssayPage';
import { PracticePage } from './features/career/PracticePage';
import { useMe } from './features/auth/session';
import type { ReactNode } from 'react';
import { FormattedMessage } from 'react-intl';
import { Mascot } from './ui/Mascot';

/** 화면 하나가 터져도 앱 전체가 하얘지지 않게 */
function ErrorScreen() {
  return (
    <div className="page"><div className="empty" role="alert"><Mascot mood="error" size={84} /><h3><FormattedMessage id="errors.INTERNAL" /></h3><p><a href="/"><FormattedMessage id="item.backHome" /></a></p></div></div>
  );
}

export const routes: RouteObject[] = [
  { path: '/login', element: <AuthPage /> },
  {
    element: <Shell />,
    errorElement: <ErrorScreen />,
    children: [
      { index: true, element: <HomePage /> },
      { path: 'welcome', element: <WelcomePage /> },
      { path: 'search', element: <SearchPage /> },
      { path: 'items/:id', element: <ItemPage /> },
      { path: 'trash', element: <TrashPage /> },
      { path: 'library', element: <LibraryPage /> },
      { path: 'universe', element: <UniversePage /> },
      { path: 'postings', element: <PostingsPage /> },
      { path: 'postings/:id', element: <PostingPage /> },
      { path: 'experiences', element: <ExperiencesPage /> },
      { path: 'experiences/:id', element: <ExperiencePage /> },
      { path: 'interview/:postingId', element: <InterviewPage /> },
      { path: 'board', element: <BoardPage /> },
      { path: 'map', element: <MapPage /> },
      { path: 'essay', element: <EssayPage /> },
      { path: 'practice', element: <PracticePage /> },
      { path: 'settings', element: <SettingsPage /> },
      { path: 'share', element: <SharedPage /> },
      { path: '*', element: <Soon titleId="errors.not_found" /> },
    ],
  },
];

function WithLocale({ children, initial }: { children: ReactNode; initial?: SupportedLocale }) {
  const me = useMe();
  return <I18n account={me.data?.locale} initial={initial}>{children}</I18n>;
}

export function App({ container, memory, locale }: { container: Container; memory?: string[]; locale?: SupportedLocale }) {
  // 시연판은 한 파일로 열리므로 주소의 # 뒤로 화면을 나눈다
  const router = memory ? createMemoryRouter(routes, { initialEntries: memory }) : import.meta.env.VITE_DEMO === '1' ? createHashRouter(routes) : createBrowserRouter(routes);
  return (
    <Providers container={container}>
      <WithLocale initial={locale}>
        <ToastProvider>
          <RouterProvider router={router} />
        </ToastProvider>
      </WithLocale>
    </Providers>
  );
}
