"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Pencil } from "lucide-react";
import { api, useLang } from "@/components/providers";
import { Btn, Card, CardTitle, Empty, Field, Modal, Spinner, Badge, Avatar, Toggle } from "@/components/ui";
import { ConfirmDialog, ReasonDialog, Toast, useAction } from "@/components/kit";
import { countryFlag } from "@/lib/countries";

type Profile = {
  user: { id: number; name: string; username: string; phone: string; bio: string; emoji: string; avatarColor: string; avatarUrl: string | null; verified: boolean; createdAt: string; lastSeenAt: string; online: boolean };
  counts: { groups: number; messages: number; calls: number; reports: number; warnings: number };
  ban: { reason: string; expiresAt: string | null; createdAt: string } | null;
  mute: { reason: string; expiresAt: string | null } | null;
  lastIp: { ip: string; country: string | null; city: string | null; region: string | null; isp: string | null; asn: number | null; device: string | null; appVersion: string | null; latitude: number | null; longitude: number | null; createdAt: string } | null;
};

type History = {
  warnings: Array<{ id: number; reason: string; createdAt: string }>;
  bans: Array<{ id: number; kind: string; reason: string; expiresAt: string | null; active: boolean; createdAt: string }>;
  reports: Array<{ id: number; reason: string; status: string; reporter: string; createdAt: string }>;
  ipHistory: Array<{ id: number; ip: string; country: string | null; city: string | null; isp: string | null; device: string | null; latitude: number | null; longitude: number | null; createdAt: string }>;
};

export default function UserDetailPage() {
  const { t } = useLang();
  const router = useRouter();
  const [id, setId] = useState(0);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [history, setHistory] = useState<History | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [confirm, setConfirm] = useState<{ kind: "disconnect" | "delete" } | null>(null);
  const [reasonFor, setReasonFor] = useState<string | null>(null);
  const [showMap, setShowMap] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [editForm, setEditForm] = useState({ name: "", username: "", bio: "", emoji: "", avatarColor: "#3b82f6", verified: false });
  const [editError, setEditError] = useState("");
  const { run, toast } = useAction();

  useEffect(() => {
    const match = /\/users\/(\d+)/.exec(window.location.pathname);
    if (match) setId(Number(match[1]));
  }, []);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const [p, h] = await Promise.all([api<Profile>(`/api/users/${id}`), api<History>(`/api/users/${id}/history`)]);
      if (p.ok) setProfile(p as unknown as Profile);
      if (h.ok) setHistory({ warnings: h.warnings ?? [], bans: h.bans ?? [], reports: h.reports ?? [], ipHistory: h.ipHistory ?? [] });
    } catch {
      /* ignore */
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const act = async (op: string, extra: Record<string, unknown> = {}): Promise<boolean> => {
    const done = await run(`/api/users/${id}/action`, { op, ...extra });
    if (done) {
      await load();
    }
    return done;
  };

  const openEdit = () => {
    if (!profile) return;
    setEditForm({
      name: profile.user.name,
      username: profile.user.username,
      bio: profile.user.bio ?? "",
      emoji: profile.user.emoji ?? "🙂",
      avatarColor: profile.user.avatarColor || "#3b82f6",
      verified: profile.user.verified,
    });
    setEditError("");
    setEditOpen(true);
  };

  const saveEdit = async () => {
    setEditError("");
    const done = await act("tahrirlash", {
      name: editForm.name,
      username: editForm.username,
      bio: editForm.bio,
      emoji: editForm.emoji,
      avatarColor: editForm.avatarColor,
      verified: editForm.verified,
    });
    if (done) setEditOpen(false);
    else setEditError(t("user_edit_check"));
  };

  if (!profile) return <Spinner label={t("loading")} />;
  const u = profile.user;
  const mapSrc =
    profile.lastIp?.latitude != null && profile.lastIp?.longitude != null
      ? `https://www.openstreetmap.org/export/embed.html?bbox=${profile.lastIp.longitude - 0.08},${profile.lastIp.latitude - 0.05},${profile.lastIp.longitude + 0.08},${profile.lastIp.latitude + 0.05}&layer=mapnik&marker=${profile.lastIp.latitude},${profile.lastIp.longitude}`
      : null;

  const fmt = (iso: string) => new Date(iso).toLocaleString("ru-RU", { dateStyle: "short", timeStyle: "short" });

  return (
    <div className="space-y-4">
      <Toast message={toast.message} tone={toast.tone} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-lg font-bold">{t("user_profile")}</h1>
        <div className="flex gap-2">
          <Btn size="sm" onClick={openEdit}>
            <span className="inline-flex items-center gap-1.5">
              <Pencil size={14} />
              {t("edit")}
            </span>
          </Btn>
          <Btn size="sm" tone="slate" onClick={() => router.push("/users")}>
            ← {t("back")}
          </Btn>
        </div>
      </div>

      {/* Profil kartasi */}
      <Card className="p-4">
        <div className="flex flex-wrap items-center gap-4">
          <Avatar emoji={u.emoji} color={u.avatarColor} url={u.avatarUrl} size={64} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-bold">{u.name}</h2>
              {u.verified ? <Badge tone="brand">✓ {t("users_verified")}</Badge> : null}
              {profile.ban ? <Badge tone="red">{t("users_banned")}</Badge> : null}
              {profile.mute ? <Badge tone="amber">{t("users_muted")}</Badge> : null}
              {u.online ? <Badge tone="green">{t("online_now")}</Badge> : null}
            </div>
            <p className="text-sm text-slate-400">@{u.username} · #{u.id}</p>
            <p className="mt-1 text-sm tabular-nums">{u.phone}</p>
            <p className="text-xs text-slate-400">{u.bio}</p>
          </div>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-3 border-t border-slate-200 pt-4 text-sm sm:grid-cols-5 dark:border-slate-800">
          <div>
            <p className="text-xs text-slate-400">{t("user_groups_count")}</p>
            <p className="text-base font-semibold">{profile.counts.groups}</p>
          </div>
          <div>
            <p className="text-xs text-slate-400">{t("user_messages_count")}</p>
            <p className="text-base font-semibold">{profile.counts.messages.toLocaleString("ru-RU")}</p>
          </div>
          <div>
            <p className="text-xs text-slate-400">{t("user_calls_count")}</p>
            <p className="text-base font-semibold">{profile.counts.calls}</p>
          </div>
          <div>
            <p className="text-xs text-slate-400">{t("user_reports_count")}</p>
            <p className="text-base font-semibold">{profile.counts.reports}</p>
          </div>
          <div>
            <p className="text-xs text-slate-400">{t("user_warnings_count")}</p>
            <p className="text-base font-semibold">{profile.counts.warnings}</p>
          </div>
        </div>
        <div className="mt-3 grid gap-2 text-sm sm:grid-cols-3">
          <div>
            <p className="text-xs text-slate-400">{t("created")}</p>
            <p>{fmt(u.createdAt)}</p>
          </div>
          <div>
            <p className="text-xs text-slate-400">{t("last_online")}</p>
            <p>{fmt(u.lastSeenAt)}</p>
          </div>
          <div>
            <p className="text-xs text-slate-400">{t("user_device")}</p>
            <p className="truncate" title={profile.lastIp?.device ?? ""}>
              {profile.lastIp?.device ?? "—"} {profile.lastIp?.appVersion ? `· v${profile.lastIp.appVersion}` : ""}
            </p>
          </div>
        </div>
      </Card>

      {/* IP va joylashuv */}
      <div className="grid gap-3 lg:grid-cols-2">
        <Card>
          <CardTitle
            right={
              profile.lastIp?.latitude != null ? (
                <Btn size="sm" tone="slate" onClick={() => setShowMap((v) => !v)}>
                  {t("user_map")}
                </Btn>
              ) : null
            }
          >
            {t("user_last_ip")}
          </CardTitle>
          {profile.lastIp ? (
            <div className="space-y-1.5 px-4 py-3 text-sm">
              <p className="font-mono text-base font-semibold">{profile.lastIp.ip}</p>
              <p>
                {countryFlag(profile.lastIp.country)} {profile.lastIp.country ?? "—"} · {profile.lastIp.city ?? "—"} · {profile.lastIp.region ?? "—"}
              </p>
              <p className="text-xs text-slate-400">
                {t("ip_isp")}: {profile.lastIp.isp ?? "—"} {profile.lastIp.asn ? `· ASN ${profile.lastIp.asn}` : ""}
              </p>
              <p className="text-xs text-slate-400">{fmt(profile.lastIp.createdAt)}</p>
            </div>
          ) : (
            <Empty text={t("user_no_ip_yet")} />
          )}
          {showMap && mapSrc ? (
            <div className="border-t border-slate-200 dark:border-slate-800">
              <iframe title="map" src={mapSrc} className="h-64 w-full rounded-b-2xl" loading="lazy" />
            </div>
          ) : null}
        </Card>

        {/* Amallar */}
        <Card>
          <CardTitle>{t("user_actions_title")}</CardTitle>
          <div className="grid grid-cols-2 gap-2 p-4 sm:grid-cols-3">
            <Btn size="sm" tone="amber" onClick={() => setReasonFor("ogohlantirish")}>
              {t("act_warn")}
            </Btn>
            <Btn size="sm" tone="slate" onClick={() => setReasonFor("mute_1h")}>
              {t("act_mute_1h")}
            </Btn>
            <Btn size="sm" tone="slate" onClick={() => setReasonFor("mute_1d")}>
              {t("act_mute_1d")}
            </Btn>
            <Btn size="sm" tone="amber" onClick={() => setReasonFor("ban_7d")}>
              {t("act_ban_7d")}
            </Btn>
            <Btn size="sm" tone="red" onClick={() => setReasonFor("ban_doimiy")}>
              {t("act_ban_forever")}
            </Btn>
            <Btn size="sm" tone="green" onClick={() => void act("unban")} disabled={!profile.ban && !profile.mute}>
              {t("act_unban")}
            </Btn>
            <Btn size="sm" tone="slate" onClick={() => setConfirm({ kind: "disconnect" })}>
              {t("act_disconnect")}
            </Btn>
            <Btn
              size="sm"
              tone="slate"
              onClick={() => {
                if (newPassword.length >= 8) void act("parol_tiklash", { password: newPassword });
                else setToastFail();
              }}
            >
              {t("act_reset_password")}
            </Btn>
            <Btn size="sm" tone="red" onClick={() => setConfirm({ kind: "delete" })}>
              {t("act_delete_account")}
            </Btn>
          </div>
          <div className="border-t border-slate-200 px-4 py-3 dark:border-slate-800">
            <Field label={t("act_new_password")} hint={t("act_new_password_hint")}>
              <input value={newPassword} onChange={(e) => setNewPassword(e.target.value)} type="text" className="w-full font-mono" />
            </Field>
          </div>
        </Card>
      </div>

      {/* IP tarixi */}
      <Card>
        <CardTitle>{t("user_ip_history")}</CardTitle>
        {!history || history.ipHistory.length === 0 ? (
          <Empty text={t("user_no_ip_yet")} />
        ) : (
          <div className="max-h-80 overflow-y-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs uppercase text-slate-400 dark:border-slate-800">
                  <th className="px-4 py-2">IP</th>
                  <th className="px-4 py-2">{t("ip_country")}</th>
                  <th className="px-4 py-2">{t("ip_city")}</th>
                  <th className="hidden px-4 py-2 sm:table-cell">{t("ip_isp")}</th>
                  <th className="hidden px-4 py-2 md:table-cell">{t("ip_device")}</th>
                  <th className="px-4 py-2">{t("date")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {history.ipHistory.map((ip) => (
                  <tr key={ip.id}>
                    <td className="px-4 py-2 font-mono text-xs">{ip.ip}</td>
                    <td className="px-4 py-2">{ip.country ? `${countryFlag(ip.country)} ${ip.country}` : "—"}</td>
                    <td className="px-4 py-2">{ip.city ?? "—"}</td>
                    <td className="hidden max-w-40 truncate px-4 py-2 text-xs text-slate-400 sm:table-cell">{ip.isp ?? "—"}</td>
                    <td className="hidden max-w-44 truncate px-4 py-2 text-xs text-slate-400 md:table-cell">{ip.device ?? "—"}</td>
                    <td className="px-4 py-2 text-xs text-slate-400">{fmt(ip.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Shaxsiy tarix */}
      <div className="grid gap-3 lg:grid-cols-3">
        <Card>
          <CardTitle>{t("user_history_bans")}</CardTitle>
          {!history || history.bans.length === 0 ? (
            <Empty text={t("empty")} />
          ) : (
            <div className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
              {history.bans.map((b) => (
                <div key={b.id} className="px-4 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <Badge tone={b.kind === "ban" ? "red" : "amber"}>{b.kind === "ban" ? t("users_banned") : t("users_muted")}</Badge>
                    <span className="text-xs text-slate-400">{fmt(b.createdAt)}</span>
                  </div>
                  <p className="mt-1 text-slate-500">{b.reason}</p>
                </div>
              ))}
            </div>
          )}
        </Card>
        <Card>
          <CardTitle>{t("user_history_warnings")}</CardTitle>
          {!history || history.warnings.length === 0 ? (
            <Empty text={t("empty")} />
          ) : (
            <div className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
              {history.warnings.map((w) => (
                <div key={w.id} className="px-4 py-2">
                  <p className="text-slate-500">{w.reason}</p>
                  <p className="text-xs text-slate-400">{fmt(w.createdAt)}</p>
                </div>
              ))}
            </div>
          )}
        </Card>
        <Card>
          <CardTitle>{t("user_history_reports")}</CardTitle>
          {!history || history.reports.length === 0 ? (
            <Empty text={t("empty")} />
          ) : (
            <div className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
              {history.reports.map((r) => (
                <div key={r.id} className="px-4 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <Badge tone={r.status === "yechilgan" ? "green" : r.status === "rad" ? "slate" : "amber"}>{r.status}</Badge>
                    <span className="text-xs text-slate-400">{fmt(r.createdAt)}</span>
                  </div>
                  <p className="mt-1 text-slate-500">{r.reason}</p>
                  <p className="text-xs text-slate-400">{r.reporter}</p>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* Tahrirlash oynasi */}
      <Modal open={editOpen} onClose={() => setEditOpen(false)} title={t("user_edit_title")}>
        <div className="space-y-3">
          <Field label={t("user_edit_name")}>
            <input value={editForm.name} onChange={(e) => setEditForm((p) => ({ ...p, name: e.target.value }))} maxLength={90} className="w-full" />
          </Field>
          <Field label={t("user_edit_username")} hint={t("user_edit_username_hint")}>
            <input value={editForm.username} onChange={(e) => setEditForm((p) => ({ ...p, username: e.target.value }))} maxLength={32} className="w-full font-mono" />
          </Field>
          <Field label={t("user_edit_bio")}>
            <textarea value={editForm.bio} onChange={(e) => setEditForm((p) => ({ ...p, bio: e.target.value }))} rows={2} maxLength={180} className="w-full resize-none" />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t("user_edit_emoji")}>
              <input value={editForm.emoji} onChange={(e) => setEditForm((p) => ({ ...p, emoji: e.target.value }))} maxLength={8} className="w-full text-center text-lg" />
            </Field>
            <Field label={t("user_edit_color")}>
              <input
                type="color"
                value={/^#[0-9a-fA-F]{6}$/.test(editForm.avatarColor) ? editForm.avatarColor : "#3b82f6"}
                onChange={(e) => setEditForm((p) => ({ ...p, avatarColor: e.target.value }))}
                className="h-10 w-full cursor-pointer rounded-lg border border-slate-300 bg-white p-1 dark:border-slate-700 dark:bg-slate-900"
              />
            </Field>
          </div>
          <div className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2.5 dark:bg-slate-800/60">
            <Toggle checked={editForm.verified} onChange={(v) => setEditForm((p) => ({ ...p, verified: v }))} />
            <span className="text-sm font-medium">✓ {t("user_edit_verified")}</span>
          </div>
          {editError ? <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-600 dark:bg-rose-500/10 dark:text-rose-300">{editError}</p> : null}
          <div className="flex items-center justify-end gap-2 pt-1">
            <Btn tone="slate" onClick={() => setEditOpen(false)}>
              {t("cancel")}
            </Btn>
            <Btn onClick={() => void saveEdit()}>{t("save")}</Btn>
          </div>
        </div>
      </Modal>

      {/* Oynalar */}
      <ReasonDialog
        open={!!reasonFor}
        title={reasonFor ? ACTION_TITLES[reasonFor] ?? reasonFor : ""}
        action={t("confirm")}
        onCancel={() => setReasonFor(null)}
        onSubmit={async (reason) => {
          const op = reasonFor;
          setReasonFor(null);
          if (op) await act(op, { reason });
        }}
      />
      <ConfirmDialog
        open={!!confirm}
        danger={confirm?.kind === "delete"}
        title={confirm?.kind === "delete" ? t("act_delete_account") : t("act_disconnect")}
        text={confirm?.kind === "delete" ? t("act_delete_confirm") : t("act_disconnect_confirm")}
        onCancel={() => setConfirm(null)}
        onConfirm={async () => {
          const kind = confirm?.kind;
          setConfirm(null);
          if (kind === "delete") {
            const done = await act("hisob_ochirish");
            if (done) router.push("/users");
          } else {
            await act("sessiya_uzish");
          }
        }}
      />
      <Toast message={toast.message} tone={toast.tone} />
    </div>
  );
}

const ACTION_TITLES: Record<string, string> = {
  ogohlantirish: "Ogohlantirish",
  mute_1h: "1 soat ovozsiz",
  mute_1d: "1 kun ovozsiz",
  ban_7d: "7 kun blok",
  ban_doimiy: "Doimiy blok",
};

function setToastFail(): void {
  // Yangi parol 8 belgidan qisqa — xato oynasi ko'rsatiladi
  window.alert("Parol kamida 8 belgi bo'lishi kerak");
}
