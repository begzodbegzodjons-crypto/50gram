import { eq, inArray, sql } from "drizzle-orm";
import { db, insertReturning, updateReturning } from "@/db";
import { chatMembers, chats, follows, users } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { fetchChats, invalidate, memo } from "@/lib/dto";
import { ensureChatExists } from "@/lib/chats";
import { suggestedUsers } from "@/lib/suggestions";
import { applyPerfDebugHeaders, createPerf, logRequestDone, timed } from "@/lib/observability";
import { apiErrorByCode } from "@/lib/api-error";

function perfRes(perf: ReturnType<typeof createPerf>, req: Request, res: Response): Response {
  logRequestDone(perf, res.status);
  const h = new Headers(res.headers);
  h.set("x-request-id", perf.requestId);
  const res2 = new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
  // TASK 11: PERF_DEBUG=1 + owner kaliti — x-perf-* sarlavhalari
  return applyPerfDebugHeaders(res2, perf, req);
}

export const dynamic = "force-dynamic";

type SuggRow = Awaited<ReturnType<typeof suggestedUsers>>[number];

function mapSuggestion(s: SuggRow, isFollowing: boolean, hasChat: boolean) {
  return {
    id: s.id,
    username: s.username,
    name: s.name,
    avatarUrl: s.avatarUrl,
    verified: s.verified,
    premium: s.premium,
    status: s.status,
    bio: s.bio,
    city: s.city,
    isFollowing,
    hasChat,
  };
}

export async function GET(req: Request) {
  const perf = createPerf(req);
  try {
  const user = await timed(perf, "auth", () => requireUser());

  const { searchParams } = new URL(req.url);
  const q = searchParams.get("q")?.trim();
  const before = searchParams.get("before") ?? undefined;
  const includeSuggestions = searchParams.get("includeSuggestions") === "1";
  const pageLimit = Math.min(Math.max(Number(searchParams.get("limit") ?? 100), 1), 200);
  // TASK 2 (perf): route darajasidagi ikkinchi memo OLIB TASHLANDI —
  // fetchChats() ichida 2s isolate kesh bor edi, bu yerda yana 2s edi (double memo).
  const list = await timed(perf, "db.chats", () => fetchChats(user.id, { before, limit: pageLimit }));

  // TASK 2 (perf): takliflar FAQAT kerak bo'lganda hisoblanadi:
  //   • chat ro'yxati bo'sh (yangi foydalanuvchi);
  //   • ?includeSuggestions=1 (UI so'raganida);
  //   • q bor (qidiruv rejimi).
  // Default /api/chats?limit=100 — 3 ta ortiqcha so'rov (suggestions + follows + members) YO'Q.
  const needSuggestions = Boolean(q) || includeSuggestions || list.length === 0;
  let suggestions: ReturnType<typeof mapSuggestion>[] = [];
  if (needSuggestions) {
    const suggRows = await timed(perf, "db.suggestions", () =>
      memo(`suggestions:${user.id}`, 60_000, () => suggestedUsers({ userId: user.id, limit: 12 })));
    const followRows = await timed(perf, "db.social", () => db.select().from(follows).where(eq(follows.followerId, user.id)));
    const following = new Set(followRows.map((f) => f.followingId));
    const memberRows = await db.select({ chatId: chatMembers.chatId, userId: chatMembers.userId }).from(chatMembers).where(eq(chatMembers.userId, user.id));
    const peerRows = memberRows.length
      ? await db.select({ chatId: chatMembers.chatId, userId: chatMembers.userId }).from(chatMembers).where(inArray(chatMembers.chatId, memberRows.map((m) => m.chatId)))
      : [];
    const talked = new Set(peerRows.filter((p) => p.userId !== user.id).map((p) => p.userId));
    suggestions = suggRows
      .filter((s) => (q ? s.username.includes(q.toLowerCase()) || s.name.toLowerCase().includes(q.toLowerCase()) : true))
      .map((s) => mapSuggestion(s, following.has(s.id), talked.has(s.id)));
  }

  const unreadTotal = list.reduce((a, c) => a + c.unread, 0);
  const nextCursor = list.length === pageLimit ? (list[list.length - 1]?.lastMessageAt ?? null) : null;
  return perfRes(perf, req, Response.json({ chats: list, suggestions, unreadTotal, nextCursor }));
  } catch (e) { logRequestDone(perf, 500); throw e; }
}

export async function POST(req: Request) {
  const user = await requireUser();
  const body = (await req.json().catch(() => ({}))) as {
    type?: "direct" | "group" | "channel";
    peerId?: string;
    title?: string;
    about?: string;
    isPublic?: boolean;
    memberIds?: string[];
    avatarUrl?: string;
  };

  if ((body.type ?? "direct") === "direct") {
    if (!body.peerId) return apiErrorByCode("peerId kerak", "VALIDATION_ERROR");
    const chatId = await ensureChatExists(user.id, body.peerId);
    // TASK 1 (Spider Mesh): chat ochish — ledger MUHRSIZ (DB yozuvi manba bo'ladi)
    console.info(JSON.stringify({ level: "info", domain: "chat", event: "chat.direct.opened", chatId, peerId: body.peerId }));
    return Response.json({ id: chatId, block: null });
  }

  const members = Array.from(
    new Set([user.id, ...(body.memberIds ?? []).filter((x): x is string => typeof x === "string" && x.length >= 8)]),
  );
  if (members.length < 1) return apiErrorByCode("A'zo tanlanmadi", "VALIDATION_ERROR");

  const [chat] = await insertReturning(chats, {
      type: body.type ?? "group",
      title: body.title?.trim() || (body.type === "channel" ? "Yangi kanal" : "Yangi guruh"),
      isPublic: Boolean((body as { isPublic?: boolean }).isPublic),
      about: body.about ?? null,
      avatarUrl: body.avatarUrl ?? null,
      ownerId: user.id,
      membersCount: members.length,
      lastMessageAt: new Date(),
    });

  for (const [i, mid] of members.entries()) {
    await db
      .insert(chatMembers)
      .values({ chatId: chat!.id, userId: mid, role: i === 0 ? "owner" : "member", pinned: i === 0 })
      .onDuplicateKeyUpdate({ set: { id: sql`id` } });
  }

  const names = await db.select({ name: users.name }).from(users).where(inArray(users.id, members));
  console.info(JSON.stringify({ level: "info", domain: "chat", event: "chat.created", chatId: chat!.id, type: body.type ?? "group" }));

  return Response.json({ id: chat!.id, block: null });
}
