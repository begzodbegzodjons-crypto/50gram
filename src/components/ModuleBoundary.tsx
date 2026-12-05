"use client";

import { Component, type ErrorInfo, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Icon } from "@/components/icons";
import type { ModuleId } from "@/modules/registry";

type Props = { module: ModuleId; title?: string; children: ReactNode };
type State = { error: Error | null };

/** Har bir bo'lim o'z qutisida: xatolik bo'lsa faqat shu bo'lim almashinadi. */
export class ModuleBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`[50gram][ui:${this.props.module}] izolyatsiya qilindi`, error.message, info.componentStack?.slice(0, 300));
  }

  render() {
    if (this.state.error) {
      return (
        <div className="mx-auto max-w-lg px-5 py-20">
          <div className="card p-6 text-center">
            <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl" style={{ background: "color-mix(in srgb,var(--danger) 14%, transparent)", color: "var(--danger)" }}>
              <Icon name="shield" size={22} />
            </span>
            <h2 className="mt-3 font-display text-lg font-bold">«{this.props.title ?? this.props.module}» bo'limida xatolik</h2>
            <p className="mt-1.5 text-[13px]" style={{ color: "var(--text-dim)" }}>
              Bu bo'lim izolyatsiya qilindi — ilovaning boshqa qismlari (chatlar, lenta, qo'ng'iroqlar) ishlayotgan holda qoladi.
            </p>
            <p className="mt-2 rounded-lg px-3 py-2 font-mono text-[11px]" style={{ background: "var(--surface-2)", color: "var(--text-mute)" }}>
              {this.state.error.message.slice(0, 160)}
            </p>
            <button className="btn btn-primary mt-4" onClick={() => this.setState({ error: null })}>
              <Icon name="refresh" size={15} /> Bo'limni qayta yuklash
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const ROUTE_MODULE: [string, ModuleId, string][] = [
  ["/app/chats", "chat", "Yozishmalar"],
  ["/app/feed", "feed", "Lenta"],
  ["/app/lenta", "feed", "Lenta"],
  ["/app/shorts", "shorts", "Shorts"],
  ["/app/people", "people", "Odamlar"],
  ["/app/media", "calls", "Qo'ng'iroqlar"],
  ["/app/mesh", "mesh", "Tizim holati"],
  ["/app/settings", "settings", "Sozlamalar"],
  ["/app/vault", "vault", "Vault"],
  ["/app/diagnostics", "core", "Diagnostika"],
  ["/app/u/", "people", "Profil"],
];

export function RouteBoundary({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? "/app";
  const match = ROUTE_MODULE.find(([p]) => pathname.startsWith(p)) ?? [pathname, "core" as ModuleId, "Bo'lim"] as [string, ModuleId, string];
  return (
    <ModuleBoundary key={pathname} module={match[1]} title={match[2]}>
      {children}
    </ModuleBoundary>
  );
}
