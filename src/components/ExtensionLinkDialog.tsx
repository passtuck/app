import { useEffect, useState } from 'react';
import { exportPrivateKeyPkcs8, seal, toB64, utf8Encoder } from '../core/index.js';
import { api, errorMessage } from '../api';
import { isLinkResult, LINK_RESPONSE, linkAad, type LinkPayload, type LinkRequest, type LinkResponse } from '../extensionLink';
import { t } from '../i18n';
import type { Session } from '../session';
import { getThemePref } from '../theme';
import { Dialog } from './Dialog';
import { Icon } from './Icon';

const REPLY_TIMEOUT_MS = 8000;

function respond(response: LinkResponse): Promise<boolean> {
  return new Promise((resolve) => {
    const done = (ok: boolean) => {
      window.removeEventListener('message', onMessage);
      window.clearTimeout(timer);
      resolve(ok);
    };
    const onMessage = (e: MessageEvent) => {
      if (e.source === window && e.origin === location.origin && isLinkResult(e.data, response.state)) done(e.data.ok);
    };
    const timer = window.setTimeout(() => done(false), REPLY_TIMEOUT_MS);
    window.addEventListener('message', onMessage);
    window.postMessage(response, location.origin);
  });
}

async function buildPayload(session: Session): Promise<LinkPayload> {
  if (!session.userKey) throw new Error('no_user_key');
  const fork = await api.extensionSession(session.token);
  const pkcs8 = await exportPrivateKeyPkcs8(session.userKey, fork.protectedPrivateKey);
  try {
    return { ...fork, privateKey: toB64(pkcs8), theme: getThemePref() };
  } finally {
    pkcs8.fill(0);
  }
}

export function ExtensionLinkDialog({ session, request, onClose }: { session: Session; request: LinkRequest; onClose: () => void }) {
  const [phase, setPhase] = useState<'ask' | 'busy' | 'done'>('ask');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (phase !== 'done') return;
    const timer = window.setTimeout(onClose, 2500);
    return () => window.clearTimeout(timer);
  }, [phase]);

  async function approve() {
    setPhase('busy');
    setError(null);
    try {
      const payload = await buildPayload(session);
      const sealed = await seal(request.publicKey, utf8Encoder.encode(JSON.stringify(payload)), linkAad(request.state));
      if (!(await respond({ type: LINK_RESPONSE, state: request.state, sealed }))) throw new Error(t('ext.noReply'));
      setPhase('done');
    } catch (e) {
      setError(e instanceof Error && e.message === t('ext.noReply') ? e.message : errorMessage(e));
      setPhase('ask');
    }
  }

  function cancel() {
    void respond({ type: LINK_RESPONSE, state: request.state, cancelled: true });
    onClose();
  }

  return (
    <Dialog title={t('ext.title')} onClose={phase === 'busy' ? () => {} : cancel}>
      {phase === 'done' ? (
        <div className="stack ext-link">
          <p className="callout ok">{t('ext.done')}</p>
        </div>
      ) : (
        <div className="stack ext-link">
          <div className="ext-link-head">
            <span className="unlock-icon">
              <Icon name="link" size={18} />
            </span>
            <p>{t('ext.text', { email: session.email })}</p>
          </div>
          <p className="note">{t('ext.warn')}</p>
          {error && <p className="error">{error}</p>}
          <div className="actions">
            <button type="button" className="pill" onClick={cancel} disabled={phase === 'busy'}>
              {t('common.cancel')}
            </button>
            <button type="button" className="pill primary" onClick={approve} disabled={phase === 'busy'}>
              {phase === 'busy' ? t('ext.busy') : t('ext.continue')}
            </button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
