interface SkeletonProps {
  width?: string | number;
  height?: string | number;
  radius?: number;
  className?: string;
}

export function Skeleton({ width = '100%', height = 14, radius = 10, className = '' }: SkeletonProps) {
  return (
    <div
      className={`skeleton ${className}`.trim()}
      style={{ width, height, borderRadius: radius }}
      aria-hidden="true"
    />
  );
}

export function ChatListSkeleton() {
  return (
    <div className="stack" style={{ padding: '8px 12px' }}>
      {[0, 1, 2, 3, 4].map((key) => (
        <div className="row" key={key} style={{ gap: 12 }}>
          <Skeleton width={44} height={44} radius={22} />
          <div className="grow stack-sm">
            <Skeleton width="55%" height={12} />
            <Skeleton width="80%" height={10} />
          </div>
        </div>
      ))}
    </div>
  );
}

export function PostSkeleton() {
  return (
    <div className="card card-pad stack">
      <div className="row">
        <Skeleton width={42} height={42} radius={21} />
        <div className="grow stack-sm">
          <Skeleton width="35%" height={12} />
          <Skeleton width="22%" height={10} />
        </div>
      </div>
      <Skeleton height={320} radius={16} />
      <Skeleton width="70%" height={12} />
    </div>
  );
}
