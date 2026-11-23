import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './ui/tokens.css';
import './ui/layout.css';
import { App } from './App';
import { createContainer } from './container';
import { registerServiceWorker } from './features/pwa/shared';

createRoot(document.getElementById('root')!).render(<StrictMode><App container={createContainer()} /></StrictMode>);
registerServiceWorker();
