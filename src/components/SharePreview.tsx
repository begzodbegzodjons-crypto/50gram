import Link from "next/link";
import { Avatar } from "@/components/ui/Avatar";

/*
 * TASK 12 — ochiq havola preview sahifasi: login talab qilmaydi.
 * Avatar + nom + bir qator + (kanal bo'lsa a'zolar soni) + "50gram'da ochish" primary.
 * Kirgan foydalanuvchi to'g'ridan-to'g'ri ilovaga yo'naltiriladi.
 */
export function SharePreview({
  name,
  username,
  avatarUrl,
  description,
  meta,
  verified,
}: {
  name: string;
  username?: string | null;
  avatarUrl?: string | null;
  description?: string | null;
  meta?: string | null;
  verified?: boolean;
}) {
  return (
    <main
      className="flex min-h-dvh items-center justify-center px-4 py-10"
      style={{ background: "var(--bg-subtle)" }}
    >
      <div className="w-full max-w-sm rounded-lg border border-border bg-surface p-6 text-center shadow-[var(--shadow-md)]">
        <div className="mb-4 flex justify-center">
          <Avatar name={name} src={avatarUrl} size={96} verified={verified} />
        </div>
        <h1 className="t-title">{name}</h1>
        {username && <p className="mt-1 t-label text-text-2">@{username}</p>}
        {meta && <p className="mt-1 t-label text-text-3">{meta}</p>}
        {description && <p className="mt-3 text-sm leading-relaxed text-text-2">{description}</p>}
        <Link
          href="/app/chats"
          className="mt-6 flex min-h-11 w-full items-center justify-center rounded-md text-white transition-colors"
          style={{ background: "var(--brand)" }}
        >
          50gram&apos;da ochish
        </Link>
        <p className="mt-4 t-micro text-text-3">50gram — O&apos;zbekistonning super-messengeri</p>
      </div>
    </main>
  );
}
