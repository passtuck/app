import { useContext, useEffect, useState } from 'react';
import type { OrgInfo } from '../api';
import { AvatarContext, loadOrgAvatar } from '../avatars';
import { Avatar } from './Icon';

type Size = 'sm' | 'md' | 'lg' | 'org';

export function OrgAvatar({ org, size = 'md', px }: { org: Pick<OrgInfo, 'id' | 'name' | 'avatarVersion'>; size?: Size; px?: number }) {
  const { token } = useContext(AvatarContext);
  const [src, setSrc] = useState<string | null>(null);
  const version = org.avatarVersion;

  useEffect(() => {
    setSrc(null);
    if (!token || !version) return;
    let alive = true;
    loadOrgAvatar(org.id, version, token).then((url) => alive && setSrc(url));
    return () => {
      alive = false;
    };
  }, [org.id, version, token]);

  const style = px ? { width: px, height: px, fontSize: Math.round(px * 0.4), borderRadius: Math.round(px * 0.22) } : undefined;
  if (src) return <img className={`avatar avatar-${size} org-logo`} src={src} alt="" style={style} draggable={false} />;
  return <Avatar name={org.name} size={size} style={style} />;
}
