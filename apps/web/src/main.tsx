import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css';
import './ui/fonts.css';
import './ui/tokens.css';
import './ui/layout.css';
import './ui/theme.css';
import { App } from './App';
import { createContainer } from './container';
import { registerServiceWorker } from './features/pwa/shared';

const container = createContainer();
const start = () => createRoot(document.getElementById('root')!).render(<StrictMode><App container={container} /></StrictMode>);
if (import.meta.env.VITE_DEMO === '1') {
  // 시연판: 가상의 공고·경험을 넣은 뒤, 로그아웃해서 로그인 화면부터 보여 준다 (서비스 워커 없음)
  void import('./demo').then(({ seedDemo }) => seedDemo(container.api)).then(() => container.api.logout()).finally(start);
} else {
  start();
  registerServiceWorker();
}
