"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Avatar, useApp } from "@/components/providers";
import { Icon } from "@/components/icons";
import { api, formatCount } from "@/lib/client";
import type { UserLite } from "@/lib/types";

type Person = UserLite & { isMe?: boolean };

export function PeopleClient({ initial, trending }: { initial: Person[]; trending: { username: string; count: number }[] }) {
  const router = useRouter();
  const { user, toast } = useApp();
  const [people, setPeople] = useState<Person[]>(initial);
  const [q, setQ] = useState("");
  const [tab, setTab] = useState<"all" | "following" | "suggested">("all");
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async (query = "") => {
    try {
      const res = await api<{ users: Person[] }>(`/api/users${query ? `?q=${encodeURIComponent(query)}` : ""}`);
      setPeople(res.users);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => load(q.trim()), 240);
    return () => clearTimeout(t);
  }, [q, load]);

  const list = useMemo(() => {
    if (tab === "following") return people.filter((p) => p.isFollowing);
    if (tab === "suggested") return people.filter((p) => !p.isFollowing && p.id !== user?.id);
    return people;
  }, [people, tab, user?.id]);

  async function toggleFollow(p: Person) {
    setBusyId(p.id);
    try {
      const res = await api<{ following: boolean }>("/api/interactions", {
        method: "POST",
        body: { action: p.isFollowing ? "unfollow" : "follow", targetId: p.id },
      });
      setPeople((l) => l.map((x) => (x.id === p.id ? { ...x, isFollowing: res.following, followers: (x.followers ?? 0) + (res.following ? 1 : -1) } : x)));
      toast(res.following ? `${p.name} kuzatilmoqda` : "Kuzatuv bekor qilindi", "ok");
    } catch (e) {
      toast(e instanceof Error ? e.message : "Amal bajarilmadi", "err");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 lg:px-6">
      <header className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold">Odamlar</h1>
          <p className="mt-1 text-[13px]" style={{ color: "var(--text-dim)" }}>
            {formatCount(people.length)} ta profil · kuzatuvlarni o'zingiz boshqarasiz
          </p>
        </div>
        <div className="flex w-full items-center gap-2 sm:w-auto">
          <Link href="/app/contacts" className="btn !py-2 text-[12px]">
            <Icon name="phone" size={15} /> Kontaktlarim
          </Link>
          <div className="relative flex-1 sm:w-72">
            <Icon name="search" size={15} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: "var(--text-mute)" }} />
            <input className="input !pl-9" placeholder="Ism, login, shahar yoki +998…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
        </div>
      </header>

      <div className="mb-5 flex flex-wrap gap-2">
        {([["all", "Barchasi"], ["following", "Kuzatilmoqda"], ["suggested", "Takliflar"]] as const).map(([k, label]) => (
          <button
            key={k}
            onClick={() => setTab(k)}
            className="rounded-full px-4 py-1.5 text-[12.5px] font-semibold transition-colors"
            style={tab === k ? { background: "var(--accent)", color: "var(--accent-ink)" } : { background: "var(--surface-2)", color: "var(--text-dim)" }}
          >
            {label}
            <span className="ml-1.5 text-[10px] opacity-70">
              {k === "all" ? people.length : k === "following" ? people.filter((p) => p.isFollowing).length : people.filter((p) => !p.isFollowing).length}
            </span>
          </button>
        ))}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {list.map((p, i) => (
          <article key={p.id} className="card group overflow-hidden transition-transform hover:-translate-y-0.5" style={{ animation: `rise .4s ${Math.min(i, 8) * 0.04}s both` }}>
            <div className="relative h-20" style={{ background: p.coverUrl ? undefined : `linear-gradient(135deg, hsl(${(p.username.charCodeAt(0) * 7) % 360} 55% 34%), hsl(${(p.username.charCodeAt(0) * 7 + 60) % 360} 60% 22%))` }}>
              {p.coverUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={p.coverUrl} alt="" className="h-full w-full object-cover opacity-70" loading="lazy" />
              )}
              <div className="absolute inset-0" style={{ background: "linear-gradient(180deg, transparent, color-mix(in srgb,var(--surface) 92%, transparent))" }} />
            </div>
            <div className="-mt-8 px-4 pb-4">
              <div className="flex items-end justify-between">
                <Avatar name={p.name} src={p.avatarUrl} size={58} status={p.status} verified={p.verified} ring={p.premium ? "story" : "none"} onClick={() => router.push(`/app/u/${p.username}`)} />
                {p.id !== user?.id && (
                  <button
                    onClick={() => toggleFollow(p)}
                    disabled={busyId === p.id}
                    className="btn !px-3 !py-1.5 text-[12px]"
                    style={p.isFollowing ? { background: "var(--surface-2)" } : { background: "var(--accent)", color: "var(--accent-ink)", borderColor: "transparent" }}
                  >
                    {busyId === p.id ? "…" : p.isFollowing ? "Kuzatilgan" : "Kuzatish"}
                  </button>
                )}
                {p.id === user?.id && <span className="chip !text-[10px]" style={{ color: "var(--accent)" }}>Bu siz</span>}
              </div>
              <button onClick={() => router.push(`/app/u/${p.username}`)} className="mt-2.5 block text-left">
                <p className="flex items-center gap-1 text-[14px] font-bold">
                  {p.name} {p.premium && <Icon name="sparkle" size={12} style={{ color: "#ffb020" }} />}
                </p>
                <p className="text-[11.5px]" style={{ color: "var(--text-mute)" }}>@{p.username}{p.city ? ` · ${p.city}` : ""}{p.phone ? ` · ${p.phone}` : ""}</p>
              </button>
              {p.bio && <p className="mt-1.5 line-clamp-2 text-[12px]" style={{ color: "var(--text-dim)" }}>{p.bio}</p>}
              <div className="mt-3 flex gap-4 text-[11px]" style={{ color: "var(--text-mute)" }}>
                <span><b className="text-[var(--text)]">{formatCount(p.followers ?? 0)}</b> kuzatuvchi</span>
                <span><b className="text-[var(--text)]">{formatCount(p.following ?? 0)}</b> kuzatilgan</span>
                <span><b className="text-[var(--text)]">{formatCount(p.postsCount ?? 0)}</b> post</span>
              </div>
            </div>
          </article>
        ))}
      </div>

      {list.length === 0 && (
        <div className="card mt-4 p-12 text-center">
          <p className="text-sm font-bold">Hech kim topilmadi</p>
          <p className="mt-1 text-xs" style={{ color: "var(--text-dim)" }}>Boshqa so'z bilan qidirib ko'ring</p>
        </div>
      )}

      <div className="card mt-6 p-5">
        <p className="mb-3 flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.1em]" style={{ color: "var(--text-mute)" }}>
          <Icon name="bolt" size={13} style={{ color: "var(--accent)" }} /> Eng faol mualliflar
        </p>
        <div className="flex flex-wrap gap-2">
          {trending.map((t) => (
            <button key={t.username} onClick={() => router.push(`/app/u/${t.username}`)} className="chip !py-1.5 !text-[12px] transition-colors hover:!text-[var(--accent)]">
              @{t.username}
              <span style={{ color: "var(--accent)" }}>{t.count} post</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
