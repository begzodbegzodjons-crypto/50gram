import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/** TASK 3: Lenta endi /app/feed manzilida — eski havolalar yo'naltiriladi. */
export default function LentaPage() {
  redirect("/app/feed");
}
