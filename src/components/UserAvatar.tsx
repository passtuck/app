import { useContext, useEffect, useState } from 'react';
import { AvatarContext, loadAvatar } from '../avatars';

export function UserAvatar({
  userId,
  email,
  version,
  size = 26,
}: {
  userId: string;
  email: string;
  version: number | null;
  size?: number;
}) {
  const { token } = useContext(AvatarContext);
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    setSrc(null);
    if (!token || !version) return;
    let alive = true;
    loadAvatar(userId, version, token).then((url) => alive && setSrc(url));
    return () => {
      alive = false;
    };
  }, [userId, version, token]);

  const style = { width: size, height: size, fontSize: Math.round(size * 0.42) };
  if (src) return <img className="user-avatar" src={src} alt="" style={style} draggable={false} />;
  return (
    <span className="user-avatar letter" style={style} aria-hidden="true">
      {email[0]?.toUpperCase()}
    </span>
  );
}
