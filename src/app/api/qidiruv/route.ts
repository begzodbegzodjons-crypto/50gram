import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { searchEverything } from "@/lib/data";

export async function GET(request: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ xato: "Kirish talab qilinadi" }, { status: 401 });
  const query = new URL(request.url).searchParams.get("q") ?? "";
  if (query.trim().length < 1) return NextResponse.json({ chats: [], messages: [] });
  const results = await searchEverything(user.id, query.slice(0, 80));
  return NextResponse.json(results, { headers: { "Cache-Control": "no-store" } });
}
