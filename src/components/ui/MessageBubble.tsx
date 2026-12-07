"use client";

import { memo, type ReactNode } from "react";
import { Icon } from "@/components/icons";

/*
 * TASK 2 — MessageBubble.
 * max-width: min(75%, 520px) · o'z xabari: --bubble-out, o'ngda, radius 7.5px faqat pastki-o'ng 2px
 * boshqaning: --bubble-in + 1px --border, chapda, pastki-chap 2px
 * matn: overflow-wrap anywhere · vaqt .t-micro --text-3 inline pastki-o'ngda
 * ticklar: kulrang yuborildi, kulrang qo'sh yetkazildi, --brand qo'sh o'qildi, clock kutilmoqda
 */
export type BubbleTick = "clock" | "sent" | "delivered" | "read" | "none";

export const MessageBubble = memo(function MessageBubble({
  mine,
  children,
  media,
  header,
  footer,
  grouped,
  tick = "none",
  time,
  className = "",
  style,
  onContextMenu,
  onDoubleClick,
}: {
  mine: boolean;
  children?: ReactNode;
  media?: ReactNode;
  header?: ReactNode;
  footer?: ReactNode;
  grouped?: boolean;
  tick?: BubbleTick;
  time?: string;
  className?: string;
  style?: React.CSSProperties;
  onContextMenu?: (e: React.MouseEvent) => void;
  onDoubleClick?: () => void;
}) {
  return (
    <div
      onContextMenu={onContextMenu}
      onDoubleClick={onDoubleClick}
      className={`relative px-3 py-2 t-label ${mine ? "bg-bubble-out" : "border border-border bg-bubble-in"} ${className}`}
      style={{
        maxWidth: "min(75%, 520px)",
        borderRadius: "var(--r-bubble)",
        borderBottomRightRadius: mine ? 2 : undefined,
        borderBottomLeftRadius: mine ? undefined : 2,
        overflowWrap: "anywhere",
        marginTop: grouped ? 2 : 8,
        ...style,
      }}
    >
      {header}
      {media}
      {children}
      {footer}
      {(time || tick !== "none") && (
        <p className="mt-0.5 flex items-center justify-end gap-1 t-micro text-text-3">
          {time}
          {tick === "clock" && <Icon name="clock" size={11} />}
          {tick === "sent" && <Icon name="check" size={11} />}
          {tick === "delivered" && <Icon name="doubleCheck" size={11} />}
          {tick === "read" && <Icon name="doubleCheck" size={11} style={{ color: "var(--brand)" }} />}
        </p>
      )}
    </div>
  );
});
