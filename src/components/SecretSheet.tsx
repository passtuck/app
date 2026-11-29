import { useState } from 'react';
import { APP_NAME } from '../config';
import { copySecret } from '../hooks';
import { fmtDateTime, t } from '../i18n';
import { Icon } from './Icon';

export function downloadText(filename: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadBlob(filename: string, data: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function SecretSheet({
  kind,
  values,
  email,
  doneLabel,
  onDone,
}: {
  kind: 'key' | 'codes';
  values: string[];
  email: string;
  doneLabel: string;
  onDone: () => void;
}) {
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const title = kind === 'key' ? t('rk.fileTitle', { app: APP_NAME }) : t('bc.fileTitle', { app: APP_NAME });
  const text = [
    title,
    `${t('rk.fileAccount')}: ${email}`,
    `${t('rk.fileCreated')}: ${fmtDateTime(new Date().toISOString())}`,
    '',
    ...values,
    '',
    kind === 'key' ? t('rk.fileHint') : t('bc.fileHint'),
    '',
  ].join('\n');

  async function copy() {
    try {
      await copySecret(values.join('\n'));
      setCopied(true);
      setSaved(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {}
  }

  return (
    <div className="secret-sheet">
      <div className={kind === 'key' ? 'secret-key' : 'secret-codes'}>
        {values.map((v) => (
          <code key={v}>{v}</code>
        ))}
      </div>
      <div className="secret-actions">
        <button type="button" className="pill" onClick={copy}>
          <Icon name={copied ? 'check' : 'copy'} size={15} /> {copied ? t('rk.copied') : t('common.copy')}
        </button>
        <button
          type="button"
          className="pill"
          onClick={() => {
            downloadText(`${APP_NAME.toLowerCase()}-${kind === 'key' ? 'recovery-key' : 'backup-codes'}.txt`, text);
            setSaved(true);
          }}
        >
          <Icon name="download" size={15} /> {t('rk.download')}
        </button>
      </div>
      <label className="secret-confirm">
        <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
        <span>{kind === 'key' ? t('rk.savedCheck') : t('bc.savedCheck')}</span>
      </label>
      <button type="button" className="primary" disabled={!saved} onClick={onDone}>
        {doneLabel}
      </button>
    </div>
  );
}
