"use client";

/** Yengil SVG diagrammalar — tashqi kutubxona yo'q, tez. */

export function LineChart({ points, height = 180, color = "#1a7cff" }: { points: Array<{ d: string; c: number }>; height?: number; color?: string }) {
  if (points.length === 0) {
    return <div className="px-4 py-10 text-center text-sm text-slate-400">—</div>;
  }
  const w = 560;
  const h = height;
  const pad = { top: 14, right: 10, bottom: 22, left: 34 };
  const max = Math.max(...points.map((p) => p.c), 1);
  const stepX = (w - pad.left - pad.right) / Math.max(1, points.length - 1);
  const scaleY = (v: number) => h - pad.bottom - (v / max) * (h - pad.top - pad.bottom);
  const coords = points.map((p, i) => ({ x: pad.left + i * stepX, y: scaleY(p.c), ...p }));

  const path = coords.map((c, i) => `${i === 0 ? "M" : "L"}${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
  const area = `${path} L${coords[coords.length - 1].x.toFixed(1)},${h - pad.bottom} L${coords[0].x.toFixed(1)},${h - pad.bottom} Z`;
  const gridLines = [0, 0.5, 1].map((f) => ({ y: pad.top + f * (h - pad.top - pad.bottom), v: Math.round(max * (1 - f)) }));
  const labelEvery = Math.ceil(points.length / 7);

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full" role="img">
      {gridLines.map((g, i) => (
        <g key={i}>
          <line x1={pad.left} x2={w - pad.right} y1={g.y} y2={g.y} stroke="currentColor" className="text-slate-200 dark:text-slate-800" strokeWidth="1" />
          <text x={pad.left - 6} y={g.y + 4} textAnchor="end" fontSize="10" fill="currentColor" className="text-slate-400">
            {g.v}
          </text>
        </g>
      ))}
      <path d={area} fill={color} opacity="0.12" />
      <path d={path} fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      {coords.map((c, i) => (
        <g key={i}>
          <circle cx={c.x} cy={c.y} r="2.6" fill={color}>
            <title>{`${c.d}: ${c.c.toLocaleString("ru-RU")}`}</title>
          </circle>
          <circle cx={c.x} cy={c.y} r="9" fill="transparent">
            <title>{`${c.d}: ${c.c.toLocaleString("ru-RU")}`}</title>
          </circle>
          {i % labelEvery === 0 || i === coords.length - 1 ? (
            <text x={c.x} y={h - 6} textAnchor="middle" fontSize="9.5" fill="currentColor" className="text-slate-400">
              {c.d.slice(5)}
            </text>
          ) : null}
        </g>
      ))}
    </svg>
  );
}

export function BarsChart({ items, max = 0 }: { items: Array<{ label: string; value: number; sub?: string }>; max?: number }) {
  if (items.length === 0) {
    return <div className="px-4 py-10 text-center text-sm text-slate-400">—</div>;
  }
  const peak = Math.max(max, ...items.map((i) => i.value), 1);
  return (
    <div className="space-y-2.5 px-4 py-3">
      {items.map((item, idx) => (
        <div key={idx} className="flex items-center gap-2">
          <div className="w-36 min-w-0 shrink-0 truncate text-xs text-slate-600 dark:text-slate-300" title={item.label}>
            {item.label}
          </div>
          <div className="h-2.5 min-w-0 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div className="h-full rounded-full bg-gradient-to-r from-brand-500 to-brand-400" style={{ width: `${Math.max(2, (item.value / peak) * 100)}%` }} />
          </div>
          <div className="w-14 shrink-0 text-right text-xs font-semibold tabular-nums text-slate-700 dark:text-slate-200">{item.value.toLocaleString("ru-RU")}</div>
          {item.sub ? <div className="w-10 shrink-0 text-right text-[10px] text-slate-400">{item.sub}</div> : null}
        </div>
      ))}
    </div>
  );
}
