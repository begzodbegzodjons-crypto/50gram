"use client";

import type { JSX } from "react";

/* Skeleton shakllari: text | avatar | bubble | card. Spinner o'rniga ishlatiladi. */
export function Skeleton({
  shape = "line",
  className = "",
}: {
  shape?: "line" | "circle" | "bubble" | "card" | "text" | "avatar";
  className?: string;
}) {
  const base = "shimmer block bg-surface-2";
  const shapes: Record<string, string> = {
    line: "h-4 w-full rounded-full",
    circle: "h-11 w-11 rounded-full",
    bubble: "h-12 w-2/3 rounded-bubble",
    card: "h-24 w-full rounded-md",
    // eski nomlar (moslik)
    text: "h-4 w-full rounded-full",
    avatar: "h-11 w-11 rounded-full",
  };
  return <span aria-hidden="true" className={`${base} ${shapes[shape]} ${className}`} />;
}

export function SkeletonText({ rows = 3, className = "" }: { rows?: number; className?: string }): JSX.Element {
  return (
    <span aria-hidden="true" className={`flex flex-col gap-2 ${className}`}>
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} shape="text" className={i === rows - 1 ? "w-2/3" : ""} />
      ))}
    </span>
  );
}
