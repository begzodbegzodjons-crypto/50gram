import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { ensureLegacyImport } from "@/lib/legacy";
import { ensureMeshCapacity } from "@/lib/mesh";
import { publicHealth } from "@/lib/vault";
import { AuthCard } from "@/components/AuthCard";
import { Icon } from "@/components/icons";
import { formatCount } from "@/lib/client";

export const dynamic = "force-dynamic";

const FACTS = [
  { icon: "chat" as const, t: "Chat, guruh va kanallar", d: "Javob, reaksiya, tahrir, o'qildi belgilari" },
  { icon: "image" as const, t: "Feed va stories", d: "Post, izoh, joylashuv, hashtag" },
  { icon: "shorts" as const, t: "Vertikal shorts", d: "Silliq video oqim va musiqa" },
  { icon: "phone" as const, t: "Barqaror qo'ng'iroqlar", d: "Ovoz ustuvor, uzilishda avto-tiklash" },
];

export default async function LoginPage() {
  const user = await getCurrentUser();
  if (user) redirect("/app/chats");

  await ensureLegacyImport().catch(() => null);
  await ensureMeshCapacity().catch(() => null);
  const health = await publicHealth();

  return (
    <main className="grid min-h-screen lg:grid-cols-[1fr_auto]">
      <section className="relative hidden flex-col justify-between overflow-hidden p-12 lg:flex">
        <div className="absolute inset-0 -z-10 opacity-80" style={{ background: "radial-gradient(60% 50% at 25% 20%, color-mix(in srgb,var(--accent) 18%, transparent), transparent 70%), radial-gradient(50% 40% at 80% 70%, color-mix(in srgb,var(--accent-2) 14%, transparent), transparent 70%)" }} />
        <div className="grid-noise absolute inset-0 -z-10 opacity-30" />
        <div className="spinslow absolute -right-40 top-1/3 h-[520px] w-[520px] rounded-full border opacity-40" style={{ borderColor: "color-mix(in srgb,var(--accent) 22%, transparent)" }} />
        <div className="spinslow absolute -right-24 top-1/3 h-[360px] w-[360px] rounded-full border opacity-30" style={{ borderColor: "color-mix(in srgb,var(--text) 12%, transparent)", animationDuration: "38s" }} />

        <div className="max-w-lg">
          <span className="chip" style={{ color: "var(--accent)" }}>
            <Icon name="bolt" size={12} /> {health.headline} · {health.responseMs} ms
          </span>
          <h1 className="mt-5 font-display text-[clamp(2rem,3.4vw,3rem)] font-bold leading-tight">
            Yozishmangiz, kadrlaringiz va qisqa videolaringiz — <span style={{ color: "var(--accent)" }}>bitta ilovada</span>.
          </h1>
          <p className="mt-4 text-sm leading-relaxed" style={{ color: "var(--text-dim)" }}>
            50gram tez, chiroyli va maxfiy. Kirishdan so'ng barcha chatlar, lenta, stories, shorts va qo'ng'iroqlar bir zumda
            o'z joyida bo'ladi.
          </p>
        </div>

        <div className="grid max-w-2xl gap-3 sm:grid-cols-2">
          {FACTS.map((f) => (
            <div key={f.t} className="card flex items-start gap-3 px-4 py-3">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl" style={{ background: "var(--surface-2)", color: "var(--accent)" }}>
                <Icon name={f.icon} size={17} />
              </span>
              <div>
                <p className="text-[13px] font-bold">{f.t}</p>
                <p className="text-[11px]" style={{ color: "var(--text-dim)" }}>{f.d}</p>
              </div>
            </div>
          ))}
        </div>

        <div className="flex gap-8 text-xs" style={{ color: "var(--text-mute)" }}>
          <span>{formatCount(health.community)} foydalanuvchi</span>
          <span>{formatCount(health.activity)} yozishma va post</span>
          <span>{health.uptimePct}% barqarorlik</span>
          <span>qo'ng'iroq sifati {health.callQuality}/100</span>
        </div>
      </section>

      <section className="flex items-center justify-center p-5 sm:p-10">
        <div className="w-full max-w-md">
          <AuthCard mode="login" />
          <p className="mt-4 text-center text-[11px]" style={{ color: "var(--text-mute)" }}>
            Davom etish orqali <span style={{ color: "var(--text-dim)" }}>Foydalanish shartlari</span> va{" "}
            <span style={{ color: "var(--text-dim)" }}>Maxfiylik siyosati</span>ni qabul qilasiz.
          </p>
        </div>
      </section>
    </main>
  );
}
