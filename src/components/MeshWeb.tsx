"use client";

import { useMemo, useState } from "react";

export type WebNode = {
  id: string;
  name: string;
  city: string;
  provider: string;
  status: string;
  loadPct: number;
  usersServed: number;
  latencyMs: number;
  x: number;
  y: number;
};

const PROVIDER_COLOR: Record<string, string> = {
  cloudflare: "var(--brand-cloudflare)",
  tidb: "var(--brand-tidb)",
  github: "var(--brand-github)",
};

function dist(a: WebNode, b: WebNode) {
  return Math.hypot(a.x - b.x, (a.y - b.y) * 1.15);
}

export function MeshWeb({
  nodes,
  className = "",
  showLabels = true,
  onSelect,
  activeId,
  compact = false,
}: {
  nodes: WebNode[];
  className?: string;
  showLabels?: boolean;
  onSelect?: (n: WebNode) => void;
  activeId?: string | null;
  compact?: boolean;
}) {
  const [hover, setHover] = useState<WebNode | null>(null);

  const edges = useMemo(() => {
    const out: { a: WebNode; b: WebNode; w: number }[] = [];
    const seen = new Set<string>();
    nodes.forEach((n, i) => {
      const sorted = nodes
        .map((m, j) => ({ m, j, d: dist(n, m) }))
        .filter((x) => x.j !== i)
        .sort((p, q) => p.d - q.d)
        .slice(0, 3);
      sorted.forEach(({ m }) => {
        const key = [n.id, m.id].sort().join("|");
        if (seen.has(key)) return;
        seen.add(key);
        out.push({ a: n, b: m, w: Math.max(0.4, 1.4 - dist(n, m)) });
      });
    });
    return out;
  }, [nodes]);

  const active = hover ?? nodes.find((n) => n.id === activeId) ?? null;

  return (
    <div className={`relative ${className}`}>
      <svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid meet" className="h-full w-full overflow-visible">
        <defs>
          <radialGradient id="webglow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.22" />
            <stop offset="100%" stopColor="var(--accent)" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="strand" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.75" />
            <stop offset="100%" stopColor="var(--accent-2)" stopOpacity="0.5" />
          </linearGradient>
        </defs>

        <circle cx="50" cy="50" r="46" fill="url(#webglow)" />

        {/* to'r halqalari */}
        {[12, 22, 32, 42].map((r) => (
          <circle key={r} cx="50" cy="50" r={r} fill="none" stroke="var(--text)" strokeOpacity="0.07" strokeWidth="0.22" />
        ))}
        {Array.from({ length: 16 }).map((_, i) => {
          const a = (i / 16) * Math.PI * 2;
          return (
            <line
              key={i}
              x1={50 + Math.cos(a) * 12}
              y1={50 + Math.sin(a) * 12}
              x2={50 + Math.cos(a) * 44}
              y2={50 + Math.sin(a) * 44}
              stroke="var(--text)"
              strokeOpacity="0.05"
              strokeWidth="0.18"
            />
          );
        })}

        {/* tugunlar arasdagi kanallar */}
        {edges.map((e, i) => {
          const hot = active && (e.a.id === active.id || e.b.id === active.id);
          return (
            <line
              key={`${e.a.id}-${e.b.id}`}
              x1={e.a.x * 100}
              y1={e.a.y * 100}
              x2={e.b.x * 100}
              y2={e.b.y * 100}
              stroke={hot ? "url(#strand)" : "var(--text)"}
              strokeOpacity={hot ? 0.95 : 0.22}
              strokeWidth={hot ? 0.5 : 0.28}
              className={hot ? "dashflow" : undefined}
              style={{ animationDelay: `${(i % 7) * 0.4}s` }}
            />
          );
        })}

        {/* paketlar */}
        {edges.slice(0, compact ? 4 : 9).map((e, i) => (
          <circle key={`p-${i}`} r="0.55" fill="var(--accent)" opacity="0.9">
            <animateMotion
              dur={`${3.4 + (i % 5) * 0.7}s`}
              repeatCount="indefinite"
              path={`M ${e.a.x * 100} ${e.a.y * 100} L ${e.b.x * 100} ${e.b.y * 100}`}
            />
          </circle>
        ))}

        {nodes.map((n, i) => {
          const isActive = active?.id === n.id;
          const color = PROVIDER_COLOR[n.provider] ?? "var(--accent)";
          return (
            <g
              key={n.id}
              transform={`translate(${n.x * 100} ${n.y * 100})`}
              className="cursor-pointer"
              onMouseEnter={() => setHover(n)}
              onMouseLeave={() => setHover(null)}
              onClick={() => onSelect?.(n)}
            >
              {n.status === "healthy" && (
                <circle r={isActive ? 3.4 : 2.4} fill={color} opacity="0.16" className="pulsering" style={{ animationDelay: `${i * 0.22}s` }} />
              )}
              <circle r={isActive ? 1.9 : 1.35} fill={color} opacity={n.status === "syncing" ? 0.55 : 1} />
              <circle r={isActive ? 2.7 : 2} fill="none" stroke={color} strokeOpacity={isActive ? 0.9 : 0.35} strokeWidth="0.2" />
              {showLabels && !compact && (
                <text
                  y={-3.4}
                  textAnchor="middle"
                  fontSize="2.1"
                  fill="var(--text-dim)"
                  opacity={isActive ? 1 : 0.62}
                  style={{ fontFamily: "var(--font-ui)", fontWeight: 500 }}
                >
                  {n.city}
                </text>
              )}
            </g>
          );
        })}
      </svg>

      {active && (
        <div
          className="card pointer-events-none absolute z-10 min-w-45 px-3 py-2 text-xs shadow-lg"
          style={{
            left: `calc(${active.x * 100}% + 12px)`,
            top: `calc(${active.y * 100}% - 22px)`,
          }}
        >
          <p className="font-display text-sm font-medium">{active.city}</p>
          <p style={{ color: "var(--text-mute)" }}>{active.name}</p>
          <div className="mt-1.5 flex flex-wrap gap-1">
            <span className="chip !py-0.5 !text-xs" style={{ color: PROVIDER_COLOR[active.provider] }}>
              {active.provider}
            </span>
            <span className="chip !py-0.5 !text-xs">{active.latencyMs}ms</span>
            <span className="chip !py-0.5 !text-xs">
              yuk {Math.round(active.loadPct)}%
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
