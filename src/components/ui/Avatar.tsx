"use client";

import { Icon } from "@/components/icons";
import { hueFrom, initials } from "@/lib/client";

export type AvatarSize = 28 | 36 | 44 | 48 | 56 | 96;

/* Razmerlar: 28 | 36 | 44 | 56 | 96; onlayn nuqta; bosh harflar zaxirasi */
export function Avatar({
  name,
  src,
  size = 36,
  online,
  verified,
  onClick,
  className = "",
}: {
  name: string;
  src?: string | null;
  size?: AvatarSize;
  online?: boolean;
  verified?: boolean;
  onClick?: () => void;
  className?: string;
}) {
  const hue = hueFrom(name);
  const Wrapper = onClick ? "button" : "div";
  const dot = Math.max(10, Math.round(size * 0.26));
  return (
    <Wrapper
      onClick={onClick}
      aria-label={onClick ? name : undefined}
      className={`relative shrink-0 rounded-full ${onClick ? "cursor-pointer" : ""} ${className}`}
      style={{ width: size, height: size }}
    >
      {src ? (
        <img src={src} alt={name} width={size} height={size} className="h-full w-full rounded-full object-cover" loading="lazy" />
      ) : (
        <span
          className="grid h-full w-full place-items-center rounded-full font-semibold text-white"
          style={{ fontSize: Math.round(size * 0.38), background: `linear-gradient(140deg, hsl(${hue} 62% 42%), hsl(${(hue + 48) % 360} 64% 30%))` }}
        >
          {initials(name)}
        </span>
      )}
      {online && (
        <span
          className="absolute bottom-0 right-0 rounded-full border-2 border-surface bg-online"
          style={{ width: dot, height: dot }}
        />
      )}
      {verified && (
        <span className="absolute -right-0.5 -top-0.5 text-accent-2">
          <Icon name="verified" size={Math.max(12, Math.round(size * 0.34))} />
        </span>
      )}
    </Wrapper>
  );
}
