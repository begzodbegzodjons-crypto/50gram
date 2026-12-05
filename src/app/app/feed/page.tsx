import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/** Feed bo'limi Lenta bilan almashtirildi. */
export default function FeedPage() {
  redirect("/app/lenta");
}
