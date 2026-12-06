"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon, type IconName } from "@/components/icons";
import { useApp } from "@/components/providers";
import { translate, type DictKey } from "@/lib/i18n";

/* TASK 6 — olti guruh: har biri alohida sahifa */
export const SETTINGS_GROUPS: { key: string; title: string; hint: string; icon: IconName }[] = [
  { key: "hisob", title: "Hisob", hint: "Profil, username, telefon, parol, sessiyalar", icon: "users" },
  { key: "maxfiylik", title: "Maxfiylik", hint: "Kim ko'radi, kim yozadi, bloklanganlar, oxirgi faollik", icon: "lock" },
  { key: "bildirishnomalar", title: "Bildirishnomalar", hint: "Ovoz, oldindan ko'rish, guruh, kanal", icon: "bell" },
  { key: "chatlar", title: "Chatlar", hint: "Mavzu, shrift o'lchami, media avtoyuklash, fon", icon: "chat" },
  { key: "xotira", title: "Xotira va trafik", hint: "Kesh hajmi, keshni tozalash, avtoyuklash chegaralari", icon: "database" },
  { key: "yordam", title: "Yordam", hint: "Versiya, shartlar, qo'llab-quvvatlash, chiqish", icon: "sparkle" },
];

export function SettingsHub() {
  const { settings } = useApp();
  const pathname = usePathname();
  const t = (k: DictKey) => translate(k, settings.language);

  return (
    <div className="mx-auto w-full max-w-2xl px-3 py-4 sm:px-4 sm:py-6">
      <header className="mb-5 px-1">
        <h1 className="text-xl font-semibold">{t("nav.settings")}</h1>
        <p className="mt-1 text-sm text-text-2">
          30+ parametr — hammasi bir zumda qo'llanadi va profilingizga yoziladi.
        </p>
      </header>

      <nav aria-label="Sozlamalar guruhlari" className="overflow-hidden rounded-md border border-border bg-surface">
        {SETTINGS_GROUPS.map((g, i) => (
          <Link
            key={g.key}
            href={`${pathname}/${g.key}`}
            className={`flex min-h-14 items-center gap-3 px-4 transition-colors hover:bg-surface-2 ${i > 0 ? "border-t border-border" : ""}`}
            style={{ transitionDuration: "var(--fast)" }}
          >
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-brand-soft text-brand">
              <Icon name={g.icon} size={20} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-base font-semibold">{g.title}</span>
              <span className="block truncate text-sm text-text-2">{g.hint}</span>
            </span>
            <Icon name="chevron" size={16} className="shrink-0 text-text-3" />
          </Link>
        ))}
      </nav>
    </div>
  );
}
