"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { api, useLang } from "@/components/providers";
import { Badge, Btn, Card, CardTitle, Empty, Field, Spinner, Stat } from "@/components/ui";
import { Pagination } from "@/components/ui";
import { ConfirmDialog, Toast, useAction } from "@/components/kit";

type Detail = {
  chat: { id: number; kind: string; title: string; username: string | null; description: string; emoji: string; avatarColor: string; verified: boolean; isLive: boolean; createdAt: string };
  members: Array<{ userId: number; role: string; joinedAt: string; name: string; username: string; emoji: string; avatarColor: string }>;
  memberTotal: number;
  memberPage: number;
  moderation: { state: string; reason: string | null; updatedAt: string | null };
  violations: Array<{ id: number; reason: string; status: string; createdAt: string }>;
  stats: { joined7: number; msgs7: number };
  recentMessages: Array<{ id: number; sender: string; body: string; kind: string; deleted: boolean; createdAt: string }>;
  owner: { id: number; name: string; username: string } | null;
};

export default function GroupDetailPage() {
  const { t } = useLang();
  const router = useRouter();
  const [id, setId] = useState(0);
  const [data, setData] = useState<Detail | null>(null);
  const [memberPage, setMemberPage] = useState(1);
  const [dialog, setDialog] = useState<null | { kind: "rename" | "owner" | "addAdmin" | "removeAdmin" | "freeze" | "close"; input: string }>(null);
  const { run, toast, setToast } = useAction();

  useEffect(() => {
    const match = /\/groups\/(\d+)/.exec(window.location.pathname);
    if (match) setId(Number(match[1]));
  }, []);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const result = await api<Detail>(`/api/chats/${id}?memberPage=${memberPage}`);
      if (result.ok) setData(result as unknown as Detail);
    } catch {
      /* ignore */
    }
  }, [id, memberPage]);

  useEffect(() => {
    void load();
  }, [load]);

  const act = async (op: string, extra: Record<string, unknown> = {}) => {
    const done = await run(`/api/chats/${id}/action`, { op, ...extra });
    if (done) await load();
  };

  if (!data) return <Spinner label={t("loading")} />;
  const chat = data.chat;

  const submitDialog = async () => {
    if (!dialog) return;
    const kind = dialog.kind;
    const input = dialog.input.trim();
    setDialog(null);
    if (kind === "rename" && input.length >= 2) await act("nom_ozgartirish", { title: input });
    if ((kind === "owner" || kind === "addAdmin" || kind === "removeAdmin") && Number(input) > 0) {
      await act(kind === "owner" ? "ega_almashtirish" : kind === "addAdmin" ? "admin_qoshish" : "admin_olish", { userId: Number(input) });
    }
    if ((kind === "freeze" || kind === "close") && input) await act(kind === "freeze" ? "muzlatish" : "yopish", { reason: input });
  };

  return (
    <div className="space-y-4">
      <Toast message={toast.message} tone={toast.tone} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-lg font-bold">{t("chat_detail")}</h1>
        <Btn size="sm" tone="slate" onClick={() => router.push("/groups")}>
          ← {t("back")}
        </Btn>
      </div>

      <Card className="p-4">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl text-xl" style={{ backgroundColor: chat.avatarColor }}>
            {chat.emoji}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-bold">{chat.title}</h2>
              {chat.verified ? <Badge tone="brand">✓</Badge> : null}
              {chat.isLive ? <Badge tone="red">LIVE</Badge> : null}
              <Badge tone={data.moderation.state === "erkin" ? "green" : data.moderation.state === "muzlatilgan" ? "amber" : "red"}>
                {t(`chat_state_${data.moderation.state}`)}
              </Badge>
            </div>
            <p className="text-sm text-slate-400">
              {chat.kind === "kanal" ? t("chats_kind_kanal") : t("chats_kind_guruh")} · #{chat.id} {chat.username ? `· @${chat.username}` : ""} ·{" "}
              {new Date(chat.createdAt).toLocaleDateString("ru-RU", { day: "numeric", month: "short", year: "2-digit" })}
            </p>
            {data.owner ? (
              <p className="mt-1 text-sm">
                {t("chats_col_owner")}: <b>{data.owner.name}</b> <span className="text-xs text-slate-400">@{data.owner.username} · #{data.owner.id}</span>
              </p>
            ) : null}
            {data.moderation.reason ? <p className="mt-1 text-sm text-rose-500">{t("reason")}: {data.moderation.reason}</p> : null}
          </div>
        </div>
      </Card>

      {/* Statistika */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={t("chats_col_members")} value={data.memberTotal} tone="brand" />
        <Stat label={t("chats_col_msgs7")} value={data.stats.msgs7} tone="violet" />
        <Stat label={t("chat_daily_new")} value={data.stats.joined7} tone="green" />
        <Stat label={t("chat_violations")} value={data.violations.length} tone="red" />
      </div>

      {/* Amallar */}
      <Card>
        <CardTitle>{t("actions")}</CardTitle>
        <div className="grid grid-cols-2 gap-2 p-4 sm:grid-cols-4">
          <Btn size="sm" tone="slate" onClick={() => setDialog({ kind: "rename", input: chat.title })}>
            {t("act_rename")}
          </Btn>
          <Btn size="sm" tone="slate" onClick={() => setDialog({ kind: "owner", input: String(data.owner?.id ?? "") })}>
            {t("act_change_owner")}
          </Btn>
          <Btn size="sm" tone="slate" onClick={() => setDialog({ kind: "addAdmin", input: "" })}>
            {t("act_assign_admin")}
          </Btn>
          <Btn size="sm" tone="slate" onClick={() => setDialog({ kind: "removeAdmin", input: "" })}>
            {t("act_remove_admin")}
          </Btn>
          <Btn size="sm" tone="amber" disabled={data.moderation.state === "muzlatilgan"} onClick={() => setDialog({ kind: "freeze", input: "" })}>
            {t("act_freeze")}
          </Btn>
          <Btn size="sm" tone="red" disabled={data.moderation.state === "yopilgan"} onClick={() => setDialog({ kind: "close", input: "" })}>
            {t("act_close")}
          </Btn>
          <Btn size="sm" tone="green" disabled={data.moderation.state === "erkin"} onClick={() => void act("ochish")}>
            {t("act_unfreeze")}
          </Btn>
          <Btn size="sm" tone="slate" disabled={!chat.username} onClick={() => void act("username_boshlash")}>
            {t("act_free_username")}
          </Btn>
        </div>
        <p className="border-t border-slate-200 px-4 py-2 text-xs text-slate-400 dark:border-slate-800">
          {t("chat_freeze_note")} {t("chat_closed_note")}
        </p>
      </Card>

      {/* A'zolar */}
      <Card>
        <CardTitle right={<span className="text-xs text-slate-400">{data.memberTotal}</span>}>{t("chat_members")}</CardTitle>
        {data.members.length === 0 ? (
          <Empty text={t("empty")} />
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {data.members.map((m) => (
              <button key={m.userId} onClick={() => router.push(`/users/${m.userId}`)} className="flex w-full items-center justify-between gap-2 px-4 py-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50">
                <span className="flex min-w-0 items-center gap-2">
                  <span className="inline-flex h-8 w-8 items-center justify-center rounded-full text-sm" style={{ backgroundColor: m.avatarColor }}>
                    {m.emoji}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{m.name}</span>
                    <span className="block truncate text-xs text-slate-400">@{m.username}</span>
                  </span>
                </span>
                <Badge tone={m.role === "egasi" ? "brand" : m.role === "admin" ? "violet" : "slate"}>{m.role}</Badge>
              </button>
            ))}
          </div>
        )}
        <Pagination page={data.memberPage} limit={50} total={data.memberTotal} onPage={setMemberPage} />
      </Card>

      {/* Oxirgi xabarlar */}
      <Card>
        <CardTitle>{t("chat_recent")}</CardTitle>
        {data.recentMessages.length === 0 ? (
          <Empty text={t("empty")} />
        ) : (
          <div className="max-h-96 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
            {data.recentMessages.map((m) => (
              <div key={m.id} className="px-4 py-2 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium">{m.sender}</span>
                  <span className="text-xs text-slate-400">
                    #{m.id} · {new Date(m.createdAt).toLocaleString("ru-RU", { dateStyle: "short", timeStyle: "short" })}
                  </span>
                </div>
                <p className={m.deleted ? "text-slate-400 line-through" : ""}>
                  {m.kind === "matn" ? m.body.slice(0, 160) : `[${m.kind}]`}
                </p>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Dialoglar */}
      {dialog ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setDialog(null)}>
          <Card className="w-full max-w-sm p-4" >
            <div onClick={(e) => e.stopPropagation()}>
              <h3 className="text-base font-semibold">
                {dialog.kind === "rename" ? t("act_rename") : dialog.kind === "owner" ? t("act_change_owner") : dialog.kind === "addAdmin" ? t("act_assign_admin") : dialog.kind === "removeAdmin" ? t("act_remove_admin") : dialog.kind === "freeze" ? t("act_freeze") : t("act_close")}
              </h3>
              <div className="mt-3">
                {dialog.kind === "rename" ? (
                  <Field label={t("act_new_title")}>
                    <input value={dialog.input} onChange={(e) => setDialog({ ...dialog, input: e.target.value })} className="w-full" autoFocus />
                  </Field>
                ) : dialog.kind === "freeze" || dialog.kind === "close" ? (
                  <Field label={t("reason")}>
                    <input value={dialog.input} onChange={(e) => setDialog({ ...dialog, input: e.target.value })} className="w-full" autoFocus />
                  </Field>
                ) : (
                  <Field label={t("act_user_id")}>
                    <input value={dialog.input} onChange={(e) => setDialog({ ...dialog, input: e.target.value })} inputMode="numeric" className="w-full font-mono" autoFocus />
                  </Field>
                )}
              </div>
              <div className="mt-3 flex justify-end gap-2">
                <Btn size="sm" tone="slate" onClick={() => setDialog(null)}>
                  {t("cancel")}
                </Btn>
                <Btn size="sm" onClick={submitDialog}>
                  {t("confirm")}
                </Btn>
              </div>
            </div>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
