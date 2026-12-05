import { useState } from 'react';
import { initials } from '@/lib/format';

export type AvatarSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'xxl';

interface AvatarProps {
  src?: string | null;
  name: string;
  size?: AvatarSize;
  online?: boolean;
  className?: string;
  onClick?: () => void;
}

export function Avatar({ src, name, size = 'md', online, className = '', onClick }: AvatarProps) {
  const [failed, setFailed] = useState(false);
  const classes = `avatar ${size === 'md' ? '' : size} ${className}`.trim();
  const content = src && !failed ? (
    <img src={src} alt={name} loading="lazy" onError={() => setFailed(true)} />
  ) : (
    <span aria-hidden="true">{initials(name)}</span>
  );
  const dot = online ? <span className="online-dot" aria-hidden="true" /> : null;

  if (onClick) {
    return (
      <button type="button" className={classes} onClick={onClick} aria-label={name}>
        {content}
        {dot}
      </button>
    );
  }

  return (
    <span className={classes} role="img" aria-label={name}>
      {content}
      {dot}
    </span>
  );
}
