import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/* TASK 4 — Qo'ng'iroqlar tarixi: jurnal API yo'q, mavjud qo'ng'iroq konsoliga yo'naltiriladi */
export default function CallsPage() {
  redirect("/app/media");
}
