"use client";

import { useState } from "react";
import {
  Avatar,
  Badge,
  BadgeText,
  BottomSheet,
  Button,
  Card,
  ChatRow,
  ContextMenu,
  EmptyState,
  IconButton,
  Input,
  ListItem,
  Menu,
  MessageBubble,
  Modal,
  SectionHeader,
  Skeleton,
  SkeletonText,
  Switch,
  Tabs,
  Textarea,
  Toast,
  ToastViewport,
  type ToastItem,
} from "@/components/ui";

function KitPane({ label }: { label: string }) {
  const [sheet, setSheet] = useState(false);
  const [ctx, setCtx] = useState<{ x: number; y: number } | null>(null);
  const [modal, setModal] = useState(false);
  const [sw1, setSw1] = useState(true);
  const [sw2, setSw2] = useState(false);
  const [tab, setTab] = useState("a");
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const push = (text: string, kind: ToastItem["kind"]) =>
    setToasts((t) => [...t.slice(-2), { id: Date.now() + Math.random(), text, kind }]);
  const dismiss = (id: number) => setToasts((t) => t.filter((x) => x.id !== id));

  return (
    <div className="flex flex-col gap-6">
      <header className="sticky top-0 z-10 border-b border-border bg-surface px-4 py-3">
        <h1 className="text-xl font-medium">UI Kit — {label}</h1>
        <p className="text-sm text-text-2">Barcha primitivlar, barcha holatlar</p>
      </header>

      <div className="flex flex-col gap-2 px-4">
        <SectionHeader>Button</SectionHeader>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="primary">Asosiy</Button>
          <Button variant="secondary">Ikkilamchi</Button>
          <Button variant="ghost">Shaffof</Button>
          <Button variant="danger">Xavfli</Button>
          <Button variant="primary" disabled>O'chirilgan</Button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="primary" size="sm">sm 36px</Button>
          <Button variant="primary" size="md">md 44px</Button>
          <Button variant="primary" size="lg">lg 52px</Button>
        </div>
      </div>

      <div className="flex flex-col gap-2 px-4">
        <SectionHeader>IconButton</SectionHeader>
        <div className="flex items-center gap-2">
          <IconButton icon="search" label="Qidirish" />
          <IconButton icon="more" label="Yana" />
          <IconButton icon="mic" label="Ovozli xabar" />
          <IconButton icon="video" label="Video qo'ng'iroq" />
        </div>
      </div>

      <div className="flex flex-col gap-2 px-4">
        <SectionHeader>Avatar</SectionHeader>
        <div className="flex flex-wrap items-end gap-3">
          <Avatar name="Aziza Karimova" size={28} />
          <Avatar name="Bekzod Tosh" size={36} online />
          <Avatar name="Samarqand User" size={42} online verified />
          <Avatar name="Dilnoza Rustamova" size={56} />
          <Avatar name="Jasur" size={96} />
        </div>
      </div>

      <div className="flex flex-col gap-2 px-4">
        <SectionHeader>Input va Textarea</SectionHeader>
        <Input label="Ism" placeholder="Ismingizni kiriting" hint="Hamma ko'radigan ism" />
        <Input label="Parol" type="password" error="Parol juda qisqa" />
        <Textarea placeholder="Xabar yozing…" />
      </div>

      <div className="flex flex-col gap-2 px-4">
        <SectionHeader>Card</SectionHeader>
        <Card>
          <p className="text-base font-medium">Karta sarlavhasi</p>
          <p className="mt-1 text-sm text-text-2">Surface + border + rounded-md + padding.</p>
        </Card>
      </div>

      <div className="flex flex-col gap-2 px-4">
        <SectionHeader>Sheet va Modal</SectionHeader>
        <div className="flex gap-2">
          <Button onClick={() => setSheet(true)}>Sheet ochish</Button>
          <Button variant="secondary" onClick={() => setModal(true)}>Modal ochish</Button>
        </div>
        <BottomSheet open={sheet} onClose={() => setSheet(false)} title="BottomSheet">
          <p className="text-sm text-text-2">Mobilda — pastdan chiquvchi (burchak 16px, max 85dvh), desktopda — markazda (max 480px).</p>
        </BottomSheet>
        <Modal open={modal} onClose={() => setModal(false)} title="Modal" footer={<Button onClick={() => setModal(false)}>Yopish</Button>}>
          <p className="text-sm text-text-2">max-w-lg, ichki scroll, backdrop va Escape yopadi.</p>
        </Modal>
      </div>

      <div className="flex flex-col gap-2 px-4">
        <SectionHeader>Menu</SectionHeader>
        <Menu
          label="Amallar"
          items={[
            { icon: "eye", label: "Ko'rish", onClick: () => push("Ko'rish tanlandi", "info") },
            { icon: "edit", label: "Tahrirlash", onClick: () => push("Tahrirlash tanlandi", "info") },
            { icon: "trash", label: "O'chirish", danger: true, onClick: () => push("O'chirish tanlandi", "err") },
          ]}
        >
          {(open) => <IconButton icon="more" label="Amallar" onClick={open} />}
        </Menu>
      </div>

      <div className="flex flex-col gap-2 px-4">
        <SectionHeader>Tabs</SectionHeader>
        <Tabs
          tabs={[
            { value: "a", label: "Barchasi" },
            { value: "b", label: "O'qilmagan", badge: 4 },
            { value: "c", label: "Guruhlar" },
          ]}
          value={tab}
          onChange={setTab}
        />
      </div>

      <div className="flex flex-col gap-2 px-4">
        <SectionHeader>Badge</SectionHeader>
        <div className="flex items-center gap-3">
          <Badge count={3} />
          <Badge count={120} />
          <Badge count={2} tone="danger" />
          <Badge dot />
          <Badge dot tone="danger" />
          <BadgeText>Yangi</BadgeText>
        </div>
      </div>

      <div className="flex flex-col gap-2 px-4">
        <SectionHeader>Switch</SectionHeader>
        <div className="flex items-center gap-3">
          <Switch checked={sw1} onChange={setSw1} label="Bildirishnomalar" />
          <span className="text-sm">Bildirishnomalar: {String(sw1)}</span>
          <Switch checked={sw2} onChange={setSw2} label="Ovoz" />
          <span className="text-sm">Ovoz: {String(sw2)}</span>
        </div>
      </div>

      <div className="flex flex-col gap-2 px-4">
        <SectionHeader>ListItem</SectionHeader>
        <Card className="p-1">
          <ListItem
            avatarName="Aziza Karimova"
            avatarSrc={null}
            online
            title="Aziza Karimova"
            subtitle="Rasm · 12:40"
            trailing={<Badge count={2} />}
            onClick={() => push("Chat tanlandi", "info")}
          />
          <ListItem
            avatarName="Bekzod Toshmatov"
            title="Bekzod Toshmatov"
            subtitle="Yozgan xabaringizni o'qidi"
            trailing={<IconButton icon="mute" label="Ovozni o'chirish" />}
            onClick={() => push("Chat tanlandi", "info")}
          />
          <ListItem
            leadingIcon="hash"
            title="Umumiy guruh"
            subtitle="Aziza: bugun ko'rishamizmi?"
            trailing={<Badge dot />}
            active
          />
        </Card>
      </div>

      <div className="flex flex-col gap-2 px-4">
        <SectionHeader>EmptyState</SectionHeader>
        <EmptyState
          icon="chat"
          title="Hali chat yo'q"
          hint="Biror odam bilan suhbatni boshlang."
          action={<Button variant="primary">Odam qidirish</Button>}
        />
      </div>

      <div className="flex flex-col gap-2 px-4">
        <SectionHeader>Skeleton</SectionHeader>
        <div className="flex flex-col gap-3">
          <SkeletonText rows={2} />
          <div className="flex items-center gap-3">
            <Skeleton shape="avatar" />
            <Skeleton shape="bubble" />
          </div>
          <Skeleton shape="card" />
        </div>
      </div>

      <div className="flex flex-col gap-2 px-4">
        <SectionHeader>ChatRow</SectionHeader>
        <div className="overflow-hidden rounded-md border border-border">
          <ChatRow name="Aziza Karimova" online time="12:40" preview="Rasm" previewIcon="image" unread={2} onClick={() => push("Chat tanlandi", "info")} />
          <ChatRow name="Bekzod Toshmatov" time="10:05" preview="Yozgan xabaringizni o'qidi" muted selected />
          <ChatRow name="Umumiy guruh" time="9ch" preview="Aziza: bugun ko'rishamizmi?" pinned unread={12} />
        </div>
      </div>

      <div className="flex flex-col gap-2 px-4">
        <SectionHeader>MessageBubble</SectionHeader>
        <div className="flex flex-col gap-1 rounded-md p-2" style={{ background: "var(--bg-chat)" }}>
          <div className="flex justify-start">
            <MessageBubble mine={false} time="12:40" tick="read">Salom! Qalaysiz?</MessageBubble>
          </div>
          <div className="flex justify-end">
            <MessageBubble mine grouped time="12:41" tick="sent">Yaxshi, rahmat! Sizchi?</MessageBubble>
          </div>
          <div className="flex justify-end">
            <MessageBubble mine time="12:41" tick="clock">Kutilmoqda (offline)</MessageBubble>
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-2 px-4">
        <SectionHeader>ContextMenu (long-press / right-click)</SectionHeader>
        <button
          className="grid min-h-11 w-full place-items-center rounded-md border border-border bg-surface-2 t-label text-text-2"
          onContextMenu={(e) => { e.preventDefault(); setCtx({ x: e.clientX, y: e.clientY }); }}
          onTouchStart={(e) => {
            const t = e.touches[0];
            if (!t) return;
            const timer = setTimeout(() => setCtx({ x: t.clientX, y: t.clientY }), 500);
            const clear = () => clearTimeout(timer);
            e.currentTarget.addEventListener("touchend", clear, { once: true });
            e.currentTarget.addEventListener("touchmove", clear, { once: true });
          }}
        >
          Bu yerga bosib turing yoki o'ng tugma bilan bosing
        </button>
        <ContextMenu
          position={ctx}
          onClose={() => setCtx(null)}
          items={[
            { icon: "eye", label: "Ko'rish", onClick: () => push("Ko'rish", "info") },
            { icon: "edit", label: "Tahrirlash", onClick: () => push("Tahrirlash", "info") },
            { icon: "trash", label: "O'chirish", danger: true, onClick: () => push("O'chirish", "err") },
          ]}
        />
      </div>

      <div className="flex flex-col gap-2 px-4">
        <SectionHeader>Toast</SectionHeader>
        <div className="flex gap-2">
          <Button onClick={() => push("Saqlandi", "ok")}>Toast ok</Button>
          <Button variant="secondary" onClick={() => push("Diqqat — sinov xabari", "info")}>Toast info</Button>
          <Button variant="danger" onClick={() => push("Xatolik yuz berdi", "err")}>Toast err</Button>
        </div>
        <ToastViewport toasts={toasts} onDismiss={dismiss} />
      </div>
    </div>
  );
}

/* Ikkala tema yonma-yon — vizual regressiyani sezish oson */
export default function UIKitClient() {
  return (
    <div className="flex flex-col gap-8 lg:flex-row">
      <div data-theme="daylight" className="min-w-0 flex-1 rounded-lg border border-border bg-bg pb-10">
        <KitPane label="Daylight (yorug')" />
      </div>
      <div data-theme="dark" className="min-w-0 flex-1 rounded-lg border border-border bg-bg pb-10">
        <KitPane label="Dark (tungi)" />
      </div>
    </div>
  );
}
