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
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src="/logo.png"
      alt="50gram"
      width={size}
      height={size}
      draggable={false}
      className={`logo-mark ${className}`}
      style={{ width: size, height: size, ...style }}
    />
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
