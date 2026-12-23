import { useState } from 'react';
import { Icon } from './Icon';
import { getLocale, t } from '../i18n';
import { inTelegram } from '../telegram';

const FLAG = 'passtuck.install';

type Where = 'safari' | 'other';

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
  if (/CriOS|EdgiOS|FxiOS|OPT\/|OPiOS|Ddg\/|DuckDuckGo|YaBrowser|GSA\//.test(ua)) return 'other';
  return /Version\/[\d.]+.*Safari\//.test(ua) ? 'safari' : 'other';
}

const standalone = () => (navigator as { standalone?: boolean }).standalone === true || matchMedia('(display-mode: standalone)').matches;

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.readOnly = true;
    area.style.cssText = 'position:fixed;top:0;opacity:0';
    document.body.append(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  }
}

export function InstallHint() {
  const [where] = useState(() => (readFlag() && !standalone() && !inTelegram && !window.desktop ? installWhere(navigator.userAgent) : null));
  const [open, setOpen] = useState(where !== null);
  const [copied, setCopied] = useState(false);
  if (!open || !where) return null;

  const close = () => {
    sessionStorage.removeItem(FLAG);
    setOpen(false);
  };

  if (where === 'other') {
    const link = `${location.origin}/?install&lang=${getLocale()}`;
    return (
      <div className="install-hint" role="dialog" aria-modal="true" aria-label={t('inst.otherTitle')}>
        <div className="install-card">
          <button className="icon-btn install-x" onClick={close} aria-label={t('common.close')}><Icon name="close" /></button>
          <h2>{t('inst.otherTitle')}</h2>
          <p>{t('inst.otherText')}</p>
          <ol>
            <li><span className="install-num">1</span>{t('inst.other1')}</li>
            <li><span className="install-num">2</span>{t('inst.other2')}</li>
            <li><span className="install-num">3</span>{t('inst.other3')}</li>
          </ol>
          <code className="install-link">{link}</code>
          <button type="button" className="primary install-go" onClick={() => void copyText(link).then(setCopied)}>
            <Icon name={copied ? 'check' : 'copy'} />
            <span aria-live="polite">{t(copied ? 'inst.copied' : 'inst.copy')}</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="install-hint" role="dialog" aria-modal="true" aria-label={t('inst.title')}>
      <div className="install-card">
        <button className="icon-btn install-x" onClick={close} aria-label={t('common.close')}><Icon name="close" /></button>
        <h2>{t('inst.title')}</h2>
        <ol>
          <li><ShareIcon />{t('inst.step1')}</li>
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
