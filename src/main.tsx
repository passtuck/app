import './telegram';
import './viewport';
import './kdfThread';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { APP_NAME } from './config';
import './styles.css';
import './mobile.css';
import './theme';

document.title = APP_NAME;
if (window.desktop) document.documentElement.classList.add('desktop', `desktop-${window.desktop.platform ?? 'unknown'}`);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
