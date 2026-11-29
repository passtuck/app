import { createContext } from 'react';
import { apiBase } from './api';

export const AvatarContext = createContext<{ token: string | null }>({ token: null });

const cache = new Map<string, Promise<string | null>>();

export function loadAvatar(userId: string, version: number, token: string): Promise<string | null> {
  return loadImage(`/api/avatars/${userId}?v=${version}`, token);
}

export function loadOrgAvatar(orgId: string, version: number, token: string): Promise<string | null> {
  return loadImage(`/api/orgs/${orgId}/avatar?v=${version}`, token);
}

function loadImage(path: string, token: string): Promise<string | null> {
  const key = path;
  let p = cache.get(key);
  if (!p) {
    p = fetch(`${apiBase()}${path}`, { headers: { authorization: `Bearer ${token}` } })
      .then(async (res) => (res.ok ? URL.createObjectURL(await res.blob()) : null))
      .catch(() => {
        cache.delete(key);
        return null;
      });
    cache.set(key, p);
  }
  return p;
}

export function clearAvatars() {
  for (const p of cache.values()) p.then((url) => url && URL.revokeObjectURL(url));
  cache.clear();
}

const MAX_SIDE = 256;

export async function cropToAvatar(img: HTMLImageElement, sx: number, sy: number, side: number): Promise<string> {
  const canvas = document.createElement('canvas');
  canvas.width = MAX_SIDE;
  canvas.height = MAX_SIDE;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, sx, sy, side, side, 0, 0, MAX_SIDE, MAX_SIDE);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', 0.9));
  const out = blob && blob.type === 'image/webp' ? blob : await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!out) throw new Error('encode_failed');
  const bytes = new Uint8Array(await out.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
