import { useState } from 'react';
import { Icon } from './Icon';
import { t } from '../i18n';
import { inTelegram } from '../telegram';

const FLAG = 'passtuck.install';

type Where = 'safari' | 'chrome' | 'edge' | 'firefox' | 'webview';

function readFlag(): boolean {
  const url = new URL(location.href);
  if (url.searchParams.has('install')) {
    url.searchParams.delete('install');
    history.replaceState(history.state, '', url.pathname + url.search + url.hash);
    sessionStorage.setItem(FLAG, '1');
  }
  return sessionStorage.getItem(FLAG) === '1';
}

export function installWhere(ua: string, touch = navigator.maxTouchPoints): Where | null {
  if (!/iPhone|iPad|iPod/.test(ua) && !(/Macintosh/.test(ua) && touch > 1)) return null;
  if (/CriOS/.test(ua)) return 'chrome';
  if (/EdgiOS/.test(ua)) return 'edge';
  if (/FxiOS/.test(ua)) return 'firefox';
  if (/Version\/[\d.]+.*Safari\//.test(ua)) return 'safari';
  return 'webview';
}

const standalone = () => (navigator as { standalone?: boolean }).standalone === true || matchMedia('(display-mode: standalone)').matches;

export function InstallHint() {
  const [where] = useState(() => (readFlag() && !standalone() && !inTelegram && !window.desktop ? installWhere(navigator.userAgent) : null));
  const [open, setOpen] = useState(where !== null);
  if (!open || !where) return null;

  const close = () => {
    sessionStorage.removeItem(FLAG);
    setOpen(false);
  };

  if (where === 'webview')
    return (
      <div className="install-hint" role="dialog" aria-modal="true" aria-label={t('inst.title')}>
        <div className="install-card">
          <button className="icon-btn install-x" onClick={close} aria-label={t('common.close')}><Icon name="close" /></button>
          <h2>{t('inst.title')}</h2>
          <p>{t('inst.webview')}</p>
          <a className="primary install-go" href={`x-safari-${location.origin}/?install`}>{t('inst.openSafari')}</a>
        </div>
      </div>
    );

  const top = where === 'chrome';
  return (
    <div className={`install-hint${top ? ' top' : ''}`} role="dialog" aria-modal="true" aria-label={t('inst.title')}>
      <div className="install-card">
        <button className="icon-btn install-x" onClick={close} aria-label={t('common.close')}><Icon name="close" /></button>
        <h2>{t('inst.title')}</h2>
        <ol>
          <li><ShareIcon />{t(`inst.step1.${where}`)}</li>
          <li><PlusIcon />{t('inst.step2')}</li>
          <li><span className="install-num">3</span>{t('inst.step3')}</li>
        </ol>
      </div>
      <span className="install-arrow" aria-hidden="true" />
    </div>
  );
}

function ShareIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3v12M8 7l4-4 4 4M6 11H5v10h14V11h-1" />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
      <rect x="3.5" y="3.5" width="17" height="17" rx="4" />
      <path d="M12 8v8M8 12h8" />
    </svg>
  );
}
