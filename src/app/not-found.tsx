import Link from "next/link";
import { ArrowLeft, Search } from "lucide-react";
import { LogoMark, Wordmark } from "@/components/Logo";

export default function NotFound() {
  return (
    <div className="auth-shell grid min-h-dvh place-items-center px-4 py-10">
      <div className="auth-card w-full max-w-md rounded-3xl p-6 text-center">
        <div className="flex justify-center">
          <LogoMark size={56} />
        </div>
        <div className="mt-3 flex justify-center">
          <Wordmark size={24} />
        </div>
        <h1 className="mt-4 font-display font-bold" style={{ fontSize: 22 }}>Sahifa topilmadi</h1>
        <p className="muted mt-1" style={{ fontSize: 12.5, lineHeight: 1.6 }}>
          Havola o&apos;zgargan, suhbat o&apos;chirilgan yoki sizda bu suhbatga ruxsat yo&apos;q. Suhbatlar ro&apos;yxatiga qaytib, qaytadan urinib ko&apos;ring.
        </p>
        <div className="mt-5 flex flex-col gap-2">
          <Link href="/suhbatlar" className="btn btn-primary w-full">
            <ArrowLeft size={16} /> Suhbatlarga qaytish
          </Link>
          <Link href="/kirish" className="btn btn-ghost w-full">
            <Search size={15} /> Boshqa hisob bilan kirish
          </Link>
        </div>
        <p className="muted mt-4" style={{ fontSize: 10.5 }}>50gram · 404 xatosi</p>
      </div>
    </div>
  );
}
