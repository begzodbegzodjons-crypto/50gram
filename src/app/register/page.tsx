import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { ensureLegacyImport } from "@/lib/legacy";
import { ensureMeshCapacity } from "@/lib/mesh";
import { publicHealth } from "@/lib/vault";
import { AuthCard } from "@/components/AuthCard";
import { Icon } from "@/components/icons";
import { formatCount } from "@/lib/client";

export const dynamic = "force-dynamic";

export default async function RegisterPage() {
  const user = await getCurrentUser();
  if (user) redirect("/app/chats");

  await ensureLegacyImport().catch(() => null);
  await ensureMeshCapacity().catch(() => null);
  const health = await publicHealth();

  const steps = [
    { n: "1", t: "Hisob ochiladi", d: "Parol xavfsiz xeshlanadi, sessiyangiz himoyalanadi." },
    { n: "2", t: "Hammasi tayyor", d: "Chatlar, lenta, stories, shorts va qo'ng'iroqlar darhol ishlaydi." },
    { n: "3", t: "Nazorat sizda", d: "Maxfiylik, ko'rinish va bildirishnomalarni o'zingiz sozlaysiz." },
  ];

  return (
    <main className="grid min-h-screen lg:grid-cols-[auto_1fr]">
      <section className="flex items-center justify-center p-5 sm:p-10">
        <div className="w-full max-w-md">
          <AuthCard mode="register" />
        </div>
      </section>

      <section className="relative hidden flex-col justify-center overflow-hidden p-12 lg:flex">
        <div className="absolute inset-0 -z-10 opacity-80" style={{ background: "radial-gradient(55% 45% at 75% 25%, color-mix(in srgb,var(--accent) 18%, transparent), transparent 70%), radial-gradient(45% 40% at 20% 75%, color-mix(in srgb,var(--accent-2) 12%, transparent), transparent 70%)" }} />
        <div className="grid-noise absolute inset-0 -z-10 opacity-30" />
        <div className="spinslow absolute -left-32 bottom-10 h-[420px] w-[420px] rounded-full border opacity-40" style={{ borderColor: "color-mix(in srgb,var(--accent) 20%, transparent)" }} />

        <div className="max-w-xl">
          <span className="chip" style={{ color: "var(--accent)" }}>
            <Icon name="sparkle" size={12} /> 30 soniyada tayyor
          </span>
          <h1 className="mt-5 font-display text-[clamp(2rem,3.2vw,2.8rem)] font-bold leading-tight">
            Ro'yxatdan o'ting va darhol yozishmani boshlang
          </h1>

          <ol className="mt-8 space-y-5">
            {steps.map((s) => (
              <li key={s.n} className="flex gap-4">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl font-display text-sm font-bold" style={{ background: "color-mix(in srgb,var(--accent) 18%, transparent)", color: "var(--accent)" }}>
                  {s.n}
                </span>
                <div className="card flex-1 px-4 py-3">
                  <p className="text-sm font-bold">{s.t}</p>
                  <p className="mt-0.5 text-[12px]" style={{ color: "var(--text-dim)" }}>{s.d}</p>
                </div>
              </li>
            ))}
          </ol>

          <div className="mt-8 flex flex-wrap gap-6 text-xs" style={{ color: "var(--text-mute)" }}>
            <span>{formatCount(health.community)} foydalanuvchi allaqachon bilan</span>
            <span>{health.uptimePct}% barqarorlik</span>
            <span>qo'ng'iroq sifati {health.callQuality}/100</span>
          </div>
        </div>
      </section>
    </main>
  );
}
