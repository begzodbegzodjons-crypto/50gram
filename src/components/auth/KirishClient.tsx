"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { LoginForm } from "./LoginForm";
import { RegisterForm } from "./RegisterForm";

/**
 * Kirish/Ro'yxatdan o'tish formalari bloki — KLIENT komponent.
 * URL parametrlari (?xato, ?royxat, ?telefon) klientda o'qiladi, shuning uchun
 * sahifa to'liq STATIK prerender bo'lib, CDN asset qatlamidan xizmat qiladi —
 * har bir ochishda server ishlatilmaydi (tezkor va barqaror).
 */
export function KirishClient() {
  const params = useSearchParams();
  const isRegister = params.get("royxat") === "1";
  const xato = params.get("xato");
  const initialPhone = (params.get("telefon") ?? "").replace(/\D/g, "").slice(0, 15);

  return (
    <>
      <div className="flex rounded-xl p-1" style={{ background: "var(--panel-2)", border: "1px solid var(--border)" }}>
        <Link href="/kirish" className={`flex-1 rounded-lg py-2 text-center ${!isRegister ? "font-semibold" : "muted"}`} style={{ fontSize: 13, background: !isRegister ? "var(--panel)" : "transparent", boxShadow: !isRegister ? "var(--shadow)" : "none" }}>
          Kirish
        </Link>
        <Link href="/kirish?royxat=1" className={`flex-1 rounded-lg py-2 text-center ${isRegister ? "font-semibold" : "muted"}`} style={{ fontSize: 13, background: isRegister ? "var(--panel)" : "transparent", boxShadow: isRegister ? "var(--shadow)" : "none" }}>
          Ro&apos;yxatdan o&apos;tish
        </Link>
      </div>

      {xato ? (
        <div className="mt-3 rounded-xl px-3 py-2" style={{ background: "color-mix(in srgb, #ef4444 16%, transparent)", color: "#ff9b9b", fontSize: 12.5, lineHeight: 1.5 }}>
          {xato}
        </div>
      ) : null}

      {!isRegister ? (
        <>
          <h2 className="mt-4 font-display font-bold" style={{ fontSize: 20 }}>Hisobingizga kiring</h2>
          <p className="muted mt-1" style={{ fontSize: 12.5 }}>
            Telefon raqamingizni kiriting — tasdiqlash kodi ilovada qizil rangda ko&apos;rinadi. Parolli eski hisoblar «Parol bilan» rejimidan foydalanadi.
          </p>
          <LoginForm initialPhone={initialPhone} />
        </>
      ) : (
        <>
          <h2 className="mt-4 font-display font-bold" style={{ fontSize: 20 }}>Yangi hisob yaratish</h2>
          <p className="muted mt-1" style={{ fontSize: 12.5 }}>
            Ism va familiya hamda telefon raqamingizni kiriting — tasdiqlash kodi ilovada qizil rangda ko&apos;rinadi.
          </p>
          <RegisterForm />
        </>
      )}
    </>
  );
}
