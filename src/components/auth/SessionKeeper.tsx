"use client";

import { useEffect } from "react";

/**
 * Cookie'lar bloklangan iframe muhitlarida sessiya tokenini saqlaydi va
 * ichki havolalarga `?s=<token>` ko'rinishida qo'shib yuboradi. Middleware
 * bu tokenni o'qib, sahifani autentifikatsiyalangan holda render qiladi.
 */
export function SessionKeeper() {
  useEffect(() => {
    const KEY = "gram50_token";
    let token: string | null = null;
    try {
      const url = new URL(window.location.href);
      const fromUrl = url.searchParams.get("s");
      if (fromUrl) window.sessionStorage.setItem(KEY, fromUrl);
      token = window.sessionStorage.getItem(KEY);
    } catch {
      return;
    }
    if (!token) return;

    const decorate = (anchor: HTMLAnchorElement) => {
      const href = anchor.getAttribute("href");
      if (!href || !href.startsWith("/") || href.startsWith("/api/") || href.startsWith("//")) return;
      if (anchor.dataset.gram50 === "1") return;
      try {
        const next = new URL(href, window.location.origin);
        if (!next.searchParams.has("s")) next.searchParams.set("s", token as string);
        anchor.setAttribute("href", `${next.pathname}${next.search}`);
        anchor.dataset.gram50 = "1";
      } catch {
        /* noto'g'ri havola */
      }
    };

    const onClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      const anchor = target?.closest?.("a") as HTMLAnchorElement | null;
      if (anchor) decorate(anchor);
    };

    document.addEventListener("click", onClick, true);
    document.querySelectorAll<HTMLAnchorElement>("a[href^='/']").forEach(decorate);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  return null;
}
