import type { CSSProperties } from "react";

export function LogoMark({
  size = 40,
  className = "",
  style,
}: {
  size?: number;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <span className={`logo-mark ${className}`} style={{ width: size, height: size, ...style }} aria-label="50gram">
      <svg
        viewBox="0 0 32 32"
        width={Math.round(size * 0.62)}
        height={Math.round(size * 0.62)}
        fill="none"
        aria-hidden="true"
        style={{ position: "relative", zIndex: 1 }}
      >
        <path
          d="M27.4 4.9 4.9 13.7c-1 .38-.92 1.82.1 2.08l5.53 1.42 1.93 6.16c.28.9 1.46 1.06 1.97.26l2.5-3.94 5.32 3.88c.73.53 1.76.13 1.94-.75L28.7 6.1c.2-.96-.36-1.63-1.3-1.2Z"
          fill="white"
        />
        <path d="m11.4 17.4 11.7-8.7-9.4 10.2-.36 4.2-1.94-5.7Z" fill="#0b1621" fillOpacity="0.22" />
      </svg>
    </span>
  );
}

export function Wordmark({ className = "", size = 20 }: { className?: string; size?: number }) {
  return (
    <span className={`wordmark ${className}`} style={{ fontSize: size }}>
      50<em>gram</em>
    </span>
  );
}

export function BrandBlock({ size = 40, compact = false }: { size?: number; compact?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <LogoMark size={size} />
      {!compact && (
        <div className="leading-tight">
          <Wordmark size={Math.round(size * 0.5)} />
          <div className="muted" style={{ fontSize: 10, letterSpacing: "0.03em" }}>
            O&apos;zbek tilidagi messenjer
          </div>
        </div>
      )}
    </div>
  );
}
