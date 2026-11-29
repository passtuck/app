import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { cropToAvatar } from '../avatars';
import { t } from '../i18n';
import { Dialog } from './Dialog';

const VIEW = 280;

interface Frame {
  zoom: number;
  x: number;
  y: number;
}

export function AvatarCropper({
  file,
  onCancel,
  onSave,
  square = false,
  title,
  saveLabel,
}: {
  file: File;
  onCancel: () => void;
  onSave: (base64: string) => Promise<void>;
  square?: boolean;
  title?: string;
  saveLabel?: string;
}) {
  const [url] = useState(() => URL.createObjectURL(file));
  const imgRef = useRef<HTMLImageElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [frame, setFrame] = useState<Frame>({ zoom: 1, x: 0, y: 0 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const drag = useRef<{ px: number; py: number; x: number; y: number } | null>(null);

  useEffect(() => () => URL.revokeObjectURL(url), [url]);

  const base = size ? Math.max(VIEW / size.w, VIEW / size.h) : 1;
  const scale = base * frame.zoom;

  const clamp = (f: Frame): Frame => {
    if (!size) return f;
    const s = base * f.zoom;
    return {
      zoom: f.zoom,
      x: Math.min(0, Math.max(VIEW - size.w * s, f.x)),
      y: Math.min(0, Math.max(VIEW - size.h * s, f.y)),
    };
  };

  const onLoad = () => {
    const img = imgRef.current!;
    const w = img.naturalWidth;
    const h = img.naturalHeight;
    const s = Math.max(VIEW / w, VIEW / h);
    setSize({ w, h });
    setFrame({ zoom: 1, x: (VIEW - w * s) / 2, y: (VIEW - h * s) / 2 });
  };

  const onZoom = (zoom: number) => {
    const cx = (VIEW / 2 - frame.x) / scale;
    const cy = (VIEW / 2 - frame.y) / scale;
    const s = base * zoom;
    setFrame(clamp({ zoom, x: VIEW / 2 - cx * s, y: VIEW / 2 - cy * s }));
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { px: e.clientX, py: e.clientY, x: frame.x, y: frame.y };
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    setFrame(clamp({ zoom: frame.zoom, x: d.x + e.clientX - d.px, y: d.y + e.clientY - d.py }));
  };
  const onPointerUp = () => {
    drag.current = null;
  };

  async function save() {
    if (!size || !imgRef.current) return;
    setBusy(true);
    setError(null);
    try {
      const side = VIEW / scale;
      await onSave(await cropToAvatar(imgRef.current, -frame.x / scale, -frame.y / scale, side));
    } catch (e) {
      setError(e instanceof Error && e.message !== 'encode_failed' ? e.message : t('err.invalid_image'));
      setBusy(false);
    }
  }

  return (
    <Dialog title={title ?? t('set.avatarCropTitle')} onClose={onCancel}>
      <div
        className="cropper"
        style={{ width: VIEW, height: VIEW }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <img
          ref={imgRef}
          src={url}
          alt=""
          draggable={false}
          onLoad={onLoad}
          onError={() => setError(t('set.avatarBadFile'))}
          style={size ? { width: size.w * scale, height: size.h * scale, left: frame.x, top: frame.y } : { opacity: 0 }}
        />
        <div className={`cropper-mask${square ? ' square' : ''}`} />
      </div>
      <label className="cropper-zoom">
        {t('set.avatarZoom')}
        <input type="range" min={1} max={4} step={0.01} value={frame.zoom} onChange={(e) => onZoom(Number(e.target.value))} disabled={!size} />
      </label>
      {error && <p className="error">{error}</p>}
      <div className="actions">
        <button className="pill" onClick={onCancel} disabled={busy}>
          {t('common.cancel')}
        </button>
        <button className="pill primary" onClick={save} disabled={busy || !size}>
          {busy ? t('common.saving') : saveLabel ?? t('set.avatarSave')}
        </button>
      </div>
    </Dialog>
  );
}
