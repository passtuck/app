import { useEffect, useState } from 'react';
import { Dialog } from './Dialog';
import { t } from '../i18n';

interface Request {
  title: string;
  message: string;
  confirmLabel: string;
  danger: boolean;
  resolve: (ok: boolean) => void;
}

let show: ((r: Request) => void) | null = null;

export function confirmAction(
  message: string,
  opts: { title?: string; confirmLabel?: string; danger?: boolean } = {},
): Promise<boolean> {
  return new Promise((resolve) => {
    if (!show) return resolve(false);
    show({
      title: opts.title ?? t('confirm.title'),
      message,
      confirmLabel: opts.confirmLabel ?? t('common.delete'),
      danger: opts.danger ?? true,
      resolve,
    });
  });
}

export function ConfirmHost() {
  const [request, setRequest] = useState<Request | null>(null);

  useEffect(() => {
    show = setRequest;
    return () => {
      show = null;
    };
  }, []);

  if (!request) return null;

  const close = (ok: boolean) => {
    request.resolve(ok);
    setRequest(null);
  };

  return (
    <Dialog title={request.title} onClose={() => close(false)}>
      <p className="confirm-text">{request.message}</p>
      <div className="actions">
        <button autoFocus onClick={() => close(false)}>
          {t('common.cancel')}
        </button>
        <button className={request.danger ? 'danger-solid' : 'primary'} onClick={() => close(true)}>
          {request.confirmLabel}
        </button>
      </div>
    </Dialog>
  );
}
