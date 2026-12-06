"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Avatar, Row, Segmented, Slider, Toggle, useApp } from "@/components/providers";
import { Icon } from "@/components/icons";
import { api } from "@/lib/client";
import type { Settings } from "@/lib/types";

export function Panel({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="min-w-0 rounded-md border border-border bg-surface p-4 sm:p-5">
      <header className="mb-3">
        <h2 className="text-lg font-semibold">{title}</h2>
        {hint && <p className="mt-0.5 text-sm text-text-2">{hint}</p>}
      </header>
      {children}
    </section>
  );
}

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-semibold uppercase tracking-[0.08em] text-text-3">{label}</span>
      {children}
    </label>
  );
}

/* TASK 6 — toggle o'zgarishi darhol qo'llanadi + Toast tasdiqlash */
export function useApply() {
  const { update, toast } = useApp();
  return useCallback(
    (patch: Partial<Settings>) => {
      update(patch);
      toast("Saqlandi", "ok");
    },
    [update, toast],
  );
}

export function SettingsToggle({ title, hint, checked, onChange }: { title: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <Row title={title} hint={hint}>
      <Toggle checked={checked} onChange={onChange} label={title} />
    </Row>
  );
}

export function SegRow<T extends string>({ title, value, options, onChange }: { title: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <Row title={title}>
      <Segmented size="sm" value={value} onChange={onChange} options={options} />
    </Row>
  );
}

/* ------------------------------------------------------------------ */
/* Bloklangan foydalanuvchilar                                         */
/* ------------------------------------------------------------------ */
export function BlockedList() {
  const [rows, setRows] = useState<{ id: string; blockedId: string; user: { id: string; name: string; username: string; avatarUrl: string | null } | null }[]>([]);
  const { toast } = useApp();

  const load = useCallback(async () => {
    try {
      const res = await api<{ blocked: typeof rows }>("/api/blocks");
      setRows(res.blocked ?? []);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (!rows.length) return <p className="py-2 text-sm text-text-2">Siz hech kimni bloklamagansiz.</p>;

  return (
    <div className="space-y-2">
      {rows.map((r) => (
        <div key={r.id} className="flex items-center gap-3 rounded-md px-3 py-2" style={{ background: "var(--surface-2)" }}>
          <Avatar name={r.user?.name ?? "?"} src={r.user?.avatarUrl} size={36} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">{r.user?.name ?? "Foydalanuvchi"}</p>
            <p className="truncate text-xs text-text-3">@{r.user?.username ?? "—"}</p>
          </div>
          <button
            onClick={async () => {
              try {
                await api("/api/blocks", { method: "DELETE", body: { userId: r.blockedId } });
                setRows((x) => x.filter((y) => y.id !== r.id));
                toast("Blok bekor qilindi", "ok");
              } catch (e) {
                toast(e instanceof Error ? e.message : "Bajarilmadi", "err");
              }
            }}
            className="btn !px-3 !py-1.5 text-xs"
          >
            Bekor qilish
          </button>
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Spider Mesh — rozilik paneli (funksiya to'liq saqlab qolindi)        */
/* ------------------------------------------------------------------ */
type MeshNodeRow = {
  id: string;
  deviceId: string;
  platform: string;
  enabled: boolean;
  wifiOnly: boolean;
  chargingOnly: boolean;
  quotaBytes: number;
  usedBytes: number;
  reliabilityScore: number;
  lastSeenAt: string | null;
};

const QUOTA_CHOICES: { bytes: number; label: string }[] = [
  { bytes: 0, label: "O'chirilgan" },
  { bytes: 536870912, label: "512 MB" },
  { bytes: 1073741824, label: "1 GB" },
  { bytes: 2147483648, label: "2 GB" },
  { bytes: 5368709120, label: "5 GB" },
];

function fmtBytes(n: number): string {
  if (n >= 1073741824) return `${(n / 1073741824).toFixed(1)} GB`;
  if (n >= 1048576) return `${Math.round(n / 1048576)} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${n} B`;
}

export function SpiderMeshPanel({ settings, update }: { settings: Settings; update: (patch: Partial<Settings>) => void }) {
  const sm = settings.spiderMesh;
  const [nodes, setNodes] = useState<MeshNodeRow[]>([]);
  const [meshSystemEnabled, setMeshSystemEnabled] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const d = await api<{ nodes: MeshNodeRow[]; meshEnabled: boolean }>("/api/mesh/nodes");
      setNodes(d.nodes ?? []);
      setMeshSystemEnabled(d.meshEnabled);
    } catch {
      setNodes([]);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const setSm = (patch: Partial<Settings["spiderMesh"]>) => update({ spiderMesh: { ...sm, ...patch } });

  const revoke = async (nodeId: string) => {
    setBusy(true);
    try {
      await api(`/api/mesh/nodes/${nodeId}`, { method: "DELETE" });
      setNodes((prev) => prev.filter((n) => n.id !== nodeId));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel
      title="Spider Mesh"
      hint="Ixtiyoriy shifrlangan kesh to'ri — standart holatda O'CHIQ. Blokcheyn emas: mining/token yo'q."
    >
      {meshSystemEnabled === false && (
        <div className="mb-3 rounded-md px-3 py-2 text-xs text-text-2" style={{ background: "var(--surface-2)" }}>
          Spider Mesh xizmatda hali umumiy o'chirilgan — sozlamalaringiz saqlanadi, tarmoq yoqilganda ishlaydi.
        </div>
      )}
      <Row title="Spider Mesh'da ishtirok etish" hint="Standart holatda O'CHIQ — faqat roziligingiz bilan">
        <Toggle checked={sm.enabled} onChange={(v) => setSm({ enabled: v })} label="Spider Mesh'da ishtirok etish" />
      </Row>
      <Row title="Vaqtincha to'xtatish" hint="Sozlamalarni saqlab, uzatishni darhol to'xtatadi">
        <Toggle checked={sm.paused} onChange={(v) => setSm({ paused: v })} label="Vaqtincha to'xtatish" />
      </Row>
      <Row title="Faqat Wi-Fi orqali" hint="Mobil trafik sarflanmaydi">
        <Toggle checked={sm.wifiOnly} onChange={(v) => setSm({ wifiOnly: v })} label="Faqat Wi-Fi orqali" />
      </Row>
      <Row title="Faqat quvvatlash paytida" hint="Batareya sarfini kamaytiradi">
        <Toggle checked={sm.chargingOnly} onChange={(v) => setSm({ chargingOnly: v })} label="Faqat quvvatlash paytida" />
      </Row>
      <div className="py-3">
        <p className="mb-2 text-sm font-semibold">Xotira ajratish</p>
        <div className="flex flex-wrap gap-2">
          {QUOTA_CHOICES.map((q) => (
            <button
              key={q.bytes}
              onClick={() => setSm({ quotaBytes: q.bytes })}
              className="min-h-11 rounded-md border px-3 text-xs font-semibold"
              style={{
                borderColor: sm.quotaBytes === q.bytes ? "var(--brand)" : "var(--border)",
                background: sm.quotaBytes === q.bytes ? "var(--brand-soft)" : "var(--surface-2)",
                color: sm.quotaBytes === q.bytes ? "var(--brand)" : "var(--text-2)",
              }}
            >
              {q.label}
            </button>
          ))}
        </div>
      </div>
      <div className="rounded-md px-3 py-2.5 text-xs leading-relaxed text-text-2" style={{ background: "var(--surface-2)" }}>
        Spider Mesh qurilmangizdagi ajratilgan joyda faqat shifrlangan media bo'laklarini saqlaydi. Qurilmangiz bu
        bo'laklarning mazmunini o'qiy olmaydi. Istalgan payt tizimni o'chirishingiz yoki keshni tozalashingiz mumkin.
      </div>
      {nodes.length > 0 && (
        <div className="space-y-2 pt-2">
          {nodes.map((n) => (
            <div key={n.id} className="flex items-center justify-between rounded-md px-3 py-2" style={{ background: "var(--surface-2)" }}>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">
                  {n.platform} · {n.enabled ? "faol" : "o'chiq"}
                </p>
                <p className="text-xs text-text-3">
                  kesh: {fmtBytes(n.usedBytes)} / {fmtBytes(n.quotaBytes)} · ishonchlilik: {n.reliabilityScore}/100
                </p>
              </div>
              <button
                onClick={() => void revoke(n.id)}
                disabled={busy}
                className="btn !py-1.5 text-xs"
                style={{ color: "var(--danger)" }}
              >
                Tarmoqdan chiqish
              </button>
            </div>
          ))}
        </div>
      )}
    </Panel>
  );
}

/* Guruh sahifasi yuqori chizig'i — orqaga + sarlavha */
export function GroupHeader({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="mb-4 flex items-center gap-2">
      <Link
        href="/app/settings"
        className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-text-2 transition-colors hover:bg-surface-2"
        aria-label="Sozlamalarga qaytish"
      >
        <Icon name="arrowLeft" size={20} />
      </Link>
      <div className="min-w-0">
        <h1 className="truncate text-xl font-semibold">{title}</h1>
        {hint && <p className="truncate text-sm text-text-2">{hint}</p>}
      </div>
    </div>
  );
}
