// ============================================================================
// v327 — "50 GRAM ZBEKISTON №1" MESSENJERI (ega arxivi: 50 Gram Zbekiston
// No1.tar.gz → App.tsx). Dizayn va ishlash funksiyalari BITTA O'ZGARTIRILMAGAN
// holda dasturga moslandi (ega buyrug'i: «xech bir dizaynini funksiyalarini
// o'zgartirmaysan»). Faqat mexanik moslash: api() manzili "actions" →
// "/api/actions" (dastur backend'i — TiDB, apps/api Worker'da real saqlash).
// ============================================================================

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search, Bell, Mic, Paperclip, Send, Heart, MessageCircle, Bookmark, Share2, Play, Pause, Phone, Video, Settings, X, ChevronLeft, ChevronRight, ChevronUp, ChevronDown, Plus, Lock, CheckCheck, MoreHorizontal, Smile, Music2, Users, Zap, ShieldCheck, Globe, GitBranch, Database, Cloud, Check, Volume2, VolumeX, PhoneOff, Eye, EyeOff, Flame, Hash, Radio, Sparkles, Clock, MapPin, FileText, Image as ImageIcon, Sticker, Reply, ThumbsUp, Star, TrendingUp, Server, Activity, Layers, ArrowRight, LogOut, User, HelpCircle } from 'lucide-react';

// ---------- API ----------
async function api(action: string, args: any) {
  const res = await fetch("/api/actions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, args }) });
  const j: any = await res.json().catch(() => ({}));
  if (!res.ok || j.error) throw new Error(j.error || "Aloqa uzildi");
  return j.data;
}
const uid = () => Math.random().toString(36).slice(2, 9);

type Msg = { id: string; from: 'me' | 'them'; text: string; time: string; likes: number; liked?: boolean; replyTo?: string; sticker?: boolean; voice?: boolean };
type Chat = { id: string; name: string; role: string; online: boolean; unread: number; pinned: boolean; grad: string; last: string; time: string };
type Post = { id: string; author: string; handle: string; grad: string; text: string; likes: number; liked: boolean; saved: boolean; comments: string[]; time: string };

const CHATS: Chat[] = [
  { id: 'aziz', name: 'Azizbek', role: 'Do‘st • Toshkent', online: true, unread: 3, pinned: true, grad: 'linear-gradient(135deg,#0da678,#f2c94c)', last: 'Ertaga choyxonada ko‘rishamizmi?', time: '12:42' },
  { id: 'malika', name: 'Malika', role: 'Dizayner • Toshkent', online: true, unread: 1, pinned: true, grad: 'linear-gradient(135deg,#ec4899,#f59e0b)', last: 'Yangi dizaynni ko‘rdingmi?', time: '12:18' },
  { id: 'sardor', name: 'Sardor', role: 'Dasturchi • IT Uzbekistan', online: false, unread: 0, pinned: false, grad: 'linear-gradient(135deg,#0ea5e9,#7c3aed)', last: 'Kod tayyor, tekshirib ko‘r', time: '11:05' },
  { id: 'nilufar', name: 'Nilufar', role: 'Opa • Samarqand', online: true, unread: 2, pinned: false, grad: 'linear-gradient(135deg,#f97316,#ec4899)', last: 'Onamga salom aytgin', time: '10:44' },
  { id: 'kanal', name: '50 gram Kanali', role: 'Rasmiy kanal • 128K obunachi', online: true, unread: 12, pinned: true, grad: 'linear-gradient(135deg,#111827,#f2c94c)', last: 'Yangi yangilanish chiqdi!', time: '09:30' },
  { id: 'oila', name: 'Oila guruhi', role: '6 a’zo • Oila', online: true, unread: 0, pinned: false, grad: 'linear-gradient(135deg,#16a34a,#84cc16)', last: 'Dadam: Yakshanba hamma keladi', time: '08:12' },
  { id: 'it', name: 'IT Uzbekistan', role: 'Guruh • 4 812 a’zo', online: true, unread: 5, pinned: false, grad: 'linear-gradient(135deg,#6366f1,#06b6d4)', last: 'Kim hackathonga boradi?', time: '07:58' },
  { id: 'market', name: 'Samarkand Market', role: 'Do‘kon • Samarqand', online: false, unread: 0, pinned: false, grad: 'linear-gradient(135deg,#b45309,#facc15)', last: 'Buyurtmangiz yo‘lda', time: 'Kecha' },
];
const INITIAL_MSGS: Record<string, Msg[]> = {
  aziz: [
    { id: 'a1', from: 'them', text: 'Assalomu alaykum! 50 gram juda tez ishlayapti, yoqdimi?', time: '12:38', likes: 2 },
    { id: 'a2', from: 'me', text: 'Va alaykum assalom! Ha, juda qulay. Ayniqsa o‘rgimchak to‘ri tizimi zo‘r.', time: '12:40', likes: 1 },
    { id: 'a3', from: 'them', text: 'Ertaga choyxonada ko‘rishamizmi? Yangi loyiha haqida gaplashamiz.', time: '12:42', likes: 0 },
  ],
  malika: [
    { id: 'm1', from: 'them', text: 'Yangi dizaynni ko‘rdingmi? Oltin gradient juda chiroyli chiqdi.', time: '12:10', likes: 3 },
    { id: 'm2', from: 'me', text: 'Ha, ko‘rdim. Nozik did bilan ishlangan, haqiqatan ham.', time: '12:15', likes: 1 },
    { id: 'm3', from: 'them', text: 'Yangi dizaynni ko‘rdingmi?', time: '12:18', likes: 0 },
  ],
  sardor: [
    { id: 's1', from: 'them', text: 'Kod tayyor, tekshirib ko‘r. TiDB bilan hammasi tez ishlayapti.', time: '11:05', likes: 1 },
    { id: 's2', from: 'me', text: 'Zo‘r! Bugun kechqurun ko‘rib chiqaman.', time: '11:07', likes: 0 },
  ],
  nilufar: [
    { id: 'n1', from: 'them', text: 'Onamga salom aytgin. Yakshanba kelasanmi?', time: '10:44', likes: 0 },
  ],
  kanal: [
    { id: 'k1', from: 'them', text: '50 gram yangilanishi: endi Reels va Hikoyalar yanada tezroq!', time: '09:30', likes: 128 },
  ],
  oila: [
    { id: 'o1', from: 'them', text: 'Dadam: Yakshanba hamma keladi, osh damlaymiz.', time: '08:12', likes: 4 },
    { id: 'o2', from: 'me', text: 'Albatta kelaman! Nima olib kelay?', time: '08:14', likes: 2 },
  ],
  it: [
    { id: 'i1', from: 'them', text: 'Kim hackathonga boradi? Jamoa yig‘yapmiz.', time: '07:58', likes: 6 },
  ],
  market: [
    { id: 'mk1', from: 'them', text: 'Buyurtmangiz yo‘lda. Bugun 16:00 da yetkazib beramiz.', time: 'Kecha', likes: 0 },
  ],
};
const STORIES = [
  { id: 1, name: 'Azizbek', grad: 'linear-gradient(135deg,#0da678,#f2c94c)', text: 'Toshkentda ajoyib kun! 50 gram bilan har bir lahza tez va ishonchli.', tag: '#Toshkent' },
  { id: 2, name: 'Malika', grad: 'linear-gradient(135deg,#ec4899,#f59e0b)', text: 'Yangi dizayn ustida ishlayapman. Oltin va yashil — bizning ranglarimiz.', tag: '#Dizayn' },
  { id: 3, name: 'Sardor', grad: 'linear-gradient(135deg,#0ea5e9,#7c3aed)', text: 'Bugun 10 000 foydalanuvchi tizimga kirdi. O‘rgimchak to‘ri kengaymoqda!', tag: '#IT' },
  { id: 4, name: 'Nilufar', grad: 'linear-gradient(135deg,#f97316,#ec4899)', text: 'Samarqanddan salom! Registon kechqurun yanada go‘zal.', tag: '#Samarqand' },
  { id: 5, name: 'IT Uzbekistan', grad: 'linear-gradient(135deg,#6366f1,#06b6d4)', text: 'Hackathon boshlandi! Eng yaxshi jamoa 50 gram sovg‘asini oladi.', tag: '#Hackathon' },
];
const REELS = [
  { id: 1, author: '@azizbek', title: 'Toshkent kechalari — shahar chiroqlari ostida', music: 'Sevara — Toshkent tuni', grad: 'linear-gradient(160deg,#0f172a,#0da678 55%,#f2c94c)', likes: 12400, comments: 842 },
  { id: 2, author: '@malika.design', title: '50 gram uchun yangi interfeys qanday yasaldi?', music: 'Jasur — Yulduzlar', grad: 'linear-gradient(160deg,#3b0764,#ec4899 55%,#f59e0b)', likes: 18900, comments: 1204 },
  { id: 3, author: '@samarqand', title: 'Registon: 600 yillik tarix bir daqiqada', music: 'Anor — Samarqand', grad: 'linear-gradient(160deg,#451a03,#f97316 50%,#facc15)', likes: 31200, comments: 2100 },
  { id: 4, author: '@it.uz', title: 'O‘rgimchak to‘ri serveri qanday ishlaydi?', music: 'Tech Beat — Kod', grad: 'linear-gradient(160deg,#0c4a6e,#06b6d4 55%,#6366f1)', likes: 9800, comments: 430 },
];
const CHANNELS = [
  { id: 'c1', name: '50 gram Kanali', subs: '128K', grad: 'linear-gradient(135deg,#111827,#f2c94c)', desc: 'Rasmiy yangiliklar, yangilanishlar va tanlovlar.', posts: ['50 gram 2.0 chiqdi: Reels endi 2 barobar tezroq.', 'Yangi o‘rgimchak to‘ri tizimi 10 million foydalanuvchiga tayyor.'] },
  { id: 'c2', name: 'IT Uzbekistan', subs: '86K', grad: 'linear-gradient(135deg,#6366f1,#06b6d4)', desc: 'Dasturlash, startaplar va texnologiya yangiliklari.', posts: ['Bugun Toshkentda katta IT uchrashuv bo‘lib o‘tadi.', 'Yangi boshlovchilar uchun bepul kurs ochildi.'] },
  { id: 'c3', name: 'Samarqand Market', subs: '42K', grad: 'linear-gradient(135deg,#b45309,#facc15)', desc: 'Samarqandning eng yaxshi mahsulotlari va chegirmalar.', posts: ['Bugun non va qandolatga 20% chegirma!', 'Yangi uzum navi keldi, tatib ko‘ring.'] },
];
const CALLS = [
  { id: 'cl1', name: 'Azizbek', type: 'Video', time: 'Bugun, 12:20', dur: '12 daqiqa', missed: false, grad: 'linear-gradient(135deg,#0da678,#f2c94c)' },
  { id: 'cl2', name: 'Malika', type: 'Audio', time: 'Bugun, 10:05', dur: '4 daqiqa', missed: false, grad: 'linear-gradient(135deg,#ec4899,#f59e0b)' },
  { id: 'cl3', name: 'Sardor', type: 'Video', time: 'Kecha, 21:40', dur: '—', missed: true, grad: 'linear-gradient(135deg,#0ea5e9,#7c3aed)' },
  { id: 'cl4', name: 'Oila guruhi', type: 'Guruh audio', time: 'Kecha, 19:00', dur: '28 daqiqa', missed: false, grad: 'linear-gradient(135deg,#16a34a,#84cc16)' },
];
const THEMES = [
  { name: 'Yashil Oltin', p: '#0da678', p2: '#f2c94c' },
  { name: 'Moviy Osmon', p: '#0ea5e9', p2: '#7dd3fc' },
  { name: 'Qora Oltin', p: '#111827', p2: '#f2c94c' },
  { name: 'Pushti Gul', p: '#ec4899', p2: '#fda4af' },
  { name: 'Binafsha Tun', p: '#7c3aed', p2: '#c084fc' },
  { name: 'Oq Minimal', p: '#0f766e', p2: '#e7e5e4' },
];
const CHAT_BGS = ['#eef3ee', '#fff7e6', '#e0f2fe', '#fdf2f8', '#f3e8ff', '#f8fafc'];
const T = {
  uz: { chats: 'Suhbatlar', channels: 'Kanallar', stories: 'Hikoyalar', reels: 'Reels', feed: 'Lenta', calls: 'Qo‘ng‘iroqlar', arch: 'Arxitektura', settings: 'Sozlamalar', search: 'Qidiruv…', send: 'Yuborish', write: 'Xabar yozing…', online: 'onlayn', feedTitle: 'Lenta', newPost: 'Yangi post', create: 'E’lon qilish', storiesTitle: 'Hikoyalar', callsTitle: 'Qo‘ng‘iroqlar', channelsTitle: 'Kanallar', archTitle: 'O‘rgimchak to‘ri arxitekturasi', active: 'Faol do‘stlar', trends: 'Trend Reels', pinned: 'Pin qilingan' },
  ru: { chats: 'Чаты', channels: 'Каналы', stories: 'Истории', reels: 'Reels', feed: 'Лента', calls: 'Звонки', arch: 'Архитектура', settings: 'Настройки', search: 'Поиск…', send: 'Отправить', write: 'Написать сообщение…', online: 'в сети', feedTitle: 'Лента', newPost: 'Новый пост', create: 'Опубликовать', storiesTitle: 'Истории', callsTitle: 'Звонки', channelsTitle: 'Каналы', archTitle: 'Архитектура паутины', active: 'Активные друзья', trends: 'Трендовые Reels', pinned: 'Закреплённые' },
  en: { chats: 'Chats', channels: 'Channels', stories: 'Stories', reels: 'Reels', feed: 'Feed', calls: 'Calls', arch: 'Architecture', settings: 'Settings', search: 'Search…', send: 'Send', write: 'Write a message…', online: 'online', feedTitle: 'Feed', newPost: 'New post', create: 'Publish', storiesTitle: 'Stories', callsTitle: 'Calls', channelsTitle: 'Channels', archTitle: 'Web architecture', active: 'Active friends', trends: 'Trending Reels', pinned: 'Pinned' },
} as const;

export default function GramApp() {
  const [view, setView] = useState<'chats' | 'channels' | 'stories' | 'reels' | 'feed' | 'calls' | 'arch'>('chats');
  const [lang, setLang] = useState<'uz' | 'ru' | 'en'>('uz');
  const t = T[lang];
  const [themeIdx, setThemeIdx] = useState(0);
  const [dark, setDark] = useState(false);
  const [fontSize, setFontSize] = useState(1); // 0,1,2
  const [chatBg, setChatBg] = useState(CHAT_BGS[0]);
  const [privacy, setPrivacy] = useState({ lastSeen: true, read: true, blockchain: true });
  const [notif, setNotif] = useState({ sound: true, preview: true, stories: true });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState('aziz');
  const [messages, setMessages] = useState<Record<string, Msg[]>>(INITIAL_MSGS);
  const [input, setInput] = useState('');
  const [replyTo, setReplyTo] = useState<Msg | null>(null);
  const [showStickers, setShowStickers] = useState(false);
  const [showAttach, setShowAttach] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recSec, setRecSec] = useState(0);
  const [toast, setToast] = useState('');
  const [posts, setPosts] = useState<Post[]>([
    { id: 'p1', author: 'Malika', handle: '@malika.design', grad: 'linear-gradient(135deg,#ec4899,#f59e0b,#f2c94c)', text: 'Bugun Toshkentda quyoshli kun. Yangi dizayn tizimimizni taqdim etdik — 50 gram endi yanada chiroyli!', likes: 342, liked: false, saved: false, comments: ['Juda chiroyli!', 'Tabriklayman!'], time: '2 soat oldin' },
    { id: 'p2', author: 'Azizbek', handle: '@azizbek', grad: 'linear-gradient(135deg,#0da678,#0ea5e9,#f2c94c)', text: 'Samarqand yo‘lida. O‘zbekistonning har bir shahri — alohida dunyo.', likes: 518, liked: true, saved: true, comments: ['Yo‘lingiz bexatar bo‘lsin!'], time: '4 soat oldin' },
    { id: 'p3', author: 'IT Uzbekistan', handle: '@it.uz', grad: 'linear-gradient(135deg,#6366f1,#06b6d4)', text: '50 gram o‘rgimchak to‘ri: foydalanuvchi ko‘paygan sari tarmoq kuchayadi. Bu — kelajak arxitekturasi.', likes: 891, liked: false, saved: false, comments: ['Zo‘r tushuntirish', 'Davomli bo‘lsin'], time: '6 soat oldin' },
  ]);
  const [newPostText, setNewPostText] = useState('');
  const [newPostGrad, setNewPostGrad] = useState(0);
  const [postComment, setPostComment] = useState<Record<string, string>>({});
  const [openComments, setOpenComments] = useState<Record<string, boolean>>({});
  const [storyIdx, setStoryIdx] = useState<number | null>(null);
  const [storyLiked, setStoryLiked] = useState<Record<number, boolean>>({});
  const [storyReply, setStoryReply] = useState('');
  const [reelIdx, setReelIdx] = useState(0);
  const [reelPlaying, setReelPlaying] = useState(true);
  const [reelLiked, setReelLiked] = useState<Record<number, boolean>>({});
  const [reelFollow, setReelFollow] = useState<Record<number, boolean>>({});
  const [reelComment, setReelComment] = useState('');
  const [reelCommentsOpen, setReelCommentsOpen] = useState(false);
  const [subs, setSubs] = useState<Record<string, boolean>>({ c1: true });
  const [channelId, setChannelId] = useState('c1');
  const [channelLikes, setChannelLikes] = useState<Record<string, number>>({});
  const [activeCall, setActiveCall] = useState<{ name: string; type: string; grad: string } | null>(null);
  const [callSec, setCallSec] = useState(0);
  const [muted, setMuted] = useState(false);
  const [videoOff, setVideoOff] = useState(false);
  const [users, setUsers] = useState(250000);
  const [savedNote, setSavedNote] = useState('');
  const chatEnd = useRef<HTMLDivElement>(null);

  const theme = THEMES[themeIdx];
  const fontPx = fontSize === 0 ? 14 : fontSize === 1 ? 16 : 18;

  useEffect(() => { chatEnd.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages, selected]);
  useEffect(() => {
    if (!recording) return;
    const i = setInterval(() => setRecSec(s => s + 1), 1000);
    return () => clearInterval(i);
  }, [recording]);
  useEffect(() => {
    if (!activeCall) return;
    const i = setInterval(() => setCallSec(s => s + 1), 1000);
    return () => clearInterval(i);
  }, [activeCall]);
  useEffect(() => {
    if (!toast) return;
    const i = setTimeout(() => setToast(''), 2600);
    return () => clearTimeout(i);
  }, [toast]);

  // Load saved posts & messages
  useEffect(() => {
    (async () => {
      try {
        const [p, m] = await Promise.all([
          api('records.list', { collection: 'gram_posts' }).catch(() => null),
          api('records.list', { collection: 'gram_messages' }).catch(() => null),
        ]);
        if (p?.records?.length) {
          const loaded: Post[] = p.records.map((r: any) => r.value).filter(Boolean);
          if (loaded.length) setPosts(prev => [...loaded, ...prev]);
        }
        if (m?.records?.length) {
          setMessages(prev => {
            const next = { ...prev };
            for (const r of m.records) { const v = r.value; if (v?.chatId && v?.text) { next[v.chatId] = [...(next[v.chatId] || []), { id: r.id, from: 'me', text: v.text, time: v.time || 'hozir', likes: 0 }]; } }
            return next;
          });
        }
      } catch { /* API mavjud bo'lmasa — demo ma'lumotlar bilan davom etadi */ }
    })();
  }, []);

  const showToast = (s: string) => setToast(s);
  const fmtUsers = (n: number) => n >= 1000000 ? (n / 1000000).toFixed(1) + ' mln' : n >= 1000 ? Math.round(n / 1000) + ' ming' : String(n);
  const filteredChats = CHATS.filter(c => c.name.toLowerCase().includes(search.toLowerCase()) || c.last.toLowerCase().includes(search.toLowerCase()));
  const selChat = CHATS.find(c => c.id === selected) || CHATS[0];
  const curMsgs = messages[selected] || [];

  const sendMessage = async (text: string, extra?: Partial<Msg>) => {
    const clean = text.trim();
    if (!clean && !extra?.voice && !extra?.sticker) return;
    const msg: Msg = { id: uid(), from: 'me', text: clean || (extra?.voice ? `Ovozli xabar • 0:${String(recSec).padStart(2, '0')}` : ''), time: new Date().toLocaleTimeString('uz-UZ', { hour: '2-digit', minute: '2-digit' }), likes: 0, replyTo: replyTo?.text, ...extra };
    setMessages(prev => ({ ...prev, [selected]: [...(prev[selected] || []), msg] }));
    setInput(''); setReplyTo(null); setShowStickers(false); setShowAttach(false);
    try { await api('records.create', { collection: 'gram_messages', value: { chatId: selected, text: msg.text, time: msg.time }, idempotency_key: `msg-${msg.id}` }); setSavedNote('Xabar saqlandi'); } catch { /* offline */ }
    setTimeout(() => {
      const reply: Msg = { id: uid(), from: 'them', text: 'Tushunarli, rahmat! 50 gram orqali javob berdim.', time: new Date().toLocaleTimeString('uz-UZ', { hour: '2-digit', minute: '2-digit' }), likes: 0 };
      setMessages(prev => ({ ...prev, [selected]: [...(prev[selected] || []), reply] }));
    }, 1200);
  };

  const createPost = async () => {
    if (!newPostText.trim()) { showToast('Avval post matnini yozing'); return; }
    const grads = ['linear-gradient(135deg,#0da678,#f2c94c)', 'linear-gradient(135deg,#ec4899,#f59e0b)', 'linear-gradient(135deg,#0ea5e9,#7c3aed)', 'linear-gradient(135deg,#f97316,#facc15)'];
    const post: Post = { id: uid(), author: 'Siz', handle: '@siz', grad: grads[newPostGrad], text: newPostText.trim(), likes: 0, liked: false, saved: false, comments: [], time: 'Hozir' };
    setPosts(prev => [post, ...prev]);
    setNewPostText('');
    try { await api('records.create', { collection: 'gram_posts', value: post, idempotency_key: `post-${post.id}` }); showToast('Post lentaga qo‘shildi va saqlandi'); } catch { showToast('Post lentaga qo‘shildi'); }
  };

  const nodes = useMemo(() => {
    const count = 8 + Math.floor(Math.log10(Math.max(users, 1000) / 1000) * 12);
    const arr: { x: number; y: number; r: number; ring: number }[] = [];
    for (let i = 0; i < count; i++) {
      const ring = 1 + (i % 3);
      const angle = (i * 137.5 * Math.PI) / 180;
      const dist = 52 + ring * 48;
      arr.push({ x: 260 + Math.cos(angle) * dist, y: 200 + Math.sin(angle) * dist * 0.72, r: 5 + (i % 3) * 2, ring });
    }
    return arr;
  }, [users]);

  const navItems = [
    { key: 'chats', label: t.chats, icon: MessageCircle, badge: 23 },
    { key: 'channels', label: t.channels, icon: Radio, badge: 0 },
    { key: 'stories', label: t.stories, icon: Sparkles, badge: 0 },
    { key: 'reels', label: t.reels, icon: Play, badge: 0 },
    { key: 'feed', label: t.feed, icon: Hash, badge: 0 },
    { key: 'calls', label: t.calls, icon: Phone, badge: 1 },
    { key: 'arch', label: t.arch, icon: Server, badge: 0 },
  ] as const;

  const shellStyle: React.CSSProperties = {
    background: dark ? '#0b120e' : 'var(--bg)',
    color: dark ? '#eef3ee' : 'var(--text)',
    fontSize: fontPx,
    ['--primary' as any]: theme.p,
    ['--primary-2' as any]: theme.p2,
  };

  const startCall = (name: string, type: string, grad: string) => { setActiveCall({ name, type, grad }); setCallSec(0); setMuted(false); setVideoOff(false); };
  const fmtTime = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

  return (
    <div data-safe-area-inset-root style={{ boxSizing: 'border-box', paddingTop: 'var(--safe-area-inset-top)', minHeight: '100dvh', ...shellStyle }} className="overflow-x-clip">
      {/* HEADER */}
      <header data-safe-area-sticky-top style={{ top: 'var(--safe-area-inset-top)' }} className="sticky z-30 border-b" >
        <div className="mx-auto max-w-[1500px] px-3 sm:px-5 py-3 flex items-center gap-2 sm:gap-4" style={{ background: dark ? '#0b120e' : '#fff' }}>
          <button onClick={() => setView('chats')} className="flex items-center gap-2 shrink-0" aria-label="50 gram bosh sahifa">
            <span className="font-logo text-[26px] sm:text-[30px] leading-none font-extrabold" style={{ background: `linear-gradient(120deg, ${theme.p}, ${theme.p2})`, WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent' }}>50</span>
            <span className="font-logo text-[18px] sm:text-[20px] font-bold tracking-tight">gram</span>
            <span className="hidden md:inline-flex text-[11px] px-2 py-1 rounded-full font-bold" style={{ background: `${theme.p}1a`, color: theme.p }}>O‘zbekiston №1</span>
          </button>
          <div className="flex-1 min-w-0 max-w-[520px] mx-auto hidden sm:flex items-center gap-2 rounded-full px-4 py-2.5" style={{ background: dark ? '#18251d' : '#f1f5f1' }}>
            <Search size={18} className="shrink-0 opacity-60" />
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder={t.search} className="bg-transparent outline-none w-full text-sm" aria-label="Qidiruv" />
          </div>
          <div className="flex items-center gap-1.5 sm:gap-2 ml-auto">
            <button onClick={() => setNotifOpen(v => !v)} className="relative w-10 h-10 rounded-full grid place-items-center border" style={{ borderColor: dark ? '#2a3a2f' : '#e2e9e2', background: dark ? '#18251d' : '#fff' }} aria-label="Bildirishnomalar"><Bell size={19} /><span className="absolute top-2 right-2.5 w-2 h-2 rounded-full bg-red-500" /></button>
            <button onClick={() => setSettingsOpen(true)} className="w-10 h-10 rounded-full grid place-items-center border" style={{ borderColor: dark ? '#2a3a2f' : '#e2e9e2', background: dark ? '#18251d' : '#fff' }} aria-label="Sozlamalar"><Settings size={19} /></button>
            <button onClick={() => setProfileOpen(v => !v)} className="flex items-center gap-2 rounded-full pl-1 pr-2 py-1 border" style={{ borderColor: dark ? '#2a3a2f' : '#e2e9e2', background: dark ? '#18251d' : '#fff' }} aria-label="Profil">
              <span className="w-8 h-8 rounded-full grid place-items-center text-white font-extrabold text-sm" style={{ background: `linear-gradient(135deg, ${theme.p}, ${theme.p2})` }}>S</span>
              <span className="hidden lg:block text-sm font-bold">Siz</span>
            </button>
          </div>
        </div>
        {/* dropdowns */}
        {notifOpen && <div className="absolute right-3 sm:right-6 top-[68px] z-40 w-[300px] max-w-[calc(100vw-24px)] rounded-3xl border p-3 shadow-2xl" style={{ background: dark ? '#14201a' : '#fff', borderColor: dark ? '#2a3a2f' : '#e2e9e2' }}>
          <div className="flex justify-between items-center px-2 py-1"><b>Bildirishnomalar</b><button onClick={() => setNotifOpen(false)} aria-label="Yopish"><X size={17} /></button></div>
          {[['Malika', 'Yangi dizaynni ko‘rdingmi?', '2 daq'], ['50 gram Kanali', 'Yangi yangilanish chiqdi!', '1 soat'], ['Sardor', 'Kod tayyor', '2 soat']].map(([n, m, tm]) => (
            <button key={n} onClick={() => { setNotifOpen(false); setView('chats'); }} className="w-full text-left flex gap-3 p-2.5 rounded-2xl hover:bg-black/5"><span className="w-10 h-10 rounded-full grid place-items-center text-white font-bold shrink-0" style={{ background: theme.p }}>{n[0]}</span><span className="min-w-0"><span className="block font-bold text-sm [overflow-wrap:anywhere]">{n}</span><span className="block text-sm opacity-70 [overflow-wrap:anywhere]">{m}</span></span><span className="text-xs opacity-50 ml-auto shrink-0">{tm}</span></button>
          ))}
          <button onClick={() => { setNotifOpen(false); showToast('Barcha bildirishnomalar o‘qildi'); }} className="w-full mt-1 py-2 text-sm font-bold rounded-xl" style={{ color: theme.p }}>Barchasini o‘qildi deb belgilash</button>
        </div>}
        {profileOpen && <div className="absolute right-3 sm:right-6 top-[68px] z-40 w-[260px] rounded-3xl border p-3 shadow-2xl" style={{ background: dark ? '#14201a' : '#fff', borderColor: dark ? '#2a3a2f' : '#e2e9e2' }}>
          <div className="flex gap-3 items-center p-2"><span className="w-12 h-12 rounded-full grid place-items-center text-white text-lg font-extrabold" style={{ background: `linear-gradient(135deg,${theme.p},${theme.p2})` }}>S</span><div><b>Siz</b><div className="text-sm opacity-60">@siz • Toshkent</div></div></div>
          {[['Profilni ko‘rish', User], ['Yordam', HelpCircle], ['Chiqish', LogOut]].map(([label, Icon]: any) => (
            <button key={label} onClick={() => { setProfileOpen(false); showToast(label === 'Chiqish' ? 'Demo rejimda chiqish mavjud emas' : `${label} ochildi`); }} className="w-full flex gap-2 items-center p-2.5 rounded-xl hover:bg-black/5 text-sm font-semibold"><Icon size={17} />{label}</button>
          ))}
        </div>}
      </header>

      <div className="mx-auto max-w-[1500px] flex items-start">
        {/* LEFT NAV RAIL */}
        <nav data-safe-area-sticky-top className="hidden md:flex flex-col gap-1 sticky p-3 w-[228px] shrink-0" style={{ top: 'calc(var(--safe-area-inset-top) + 72px)' }} aria-label="Asosiy menyu">
          {navItems.map(it => (
            <button key={it.key} onClick={() => setView(it.key)} className="flex items-center gap-3 px-3.5 py-3 rounded-2xl text-left font-semibold text-[15px] transition" style={{ background: view === it.key ? theme.p : 'transparent', color: view === it.key ? '#fff' : undefined }}>
              <it.icon size={20} />{it.label}{it.badge ? <span className="ml-auto min-w-[22px] h-[22px] px-1 rounded-full grid place-items-center text-xs font-bold" style={{ background: view === it.key ? '#fff' : '#ef4444', color: view === it.key ? theme.p : '#fff' }}>{it.badge}</span> : null}
            </button>
          ))}
          <button onClick={() => setSettingsOpen(true)} className="flex items-center gap-3 px-3.5 py-3 rounded-2xl font-semibold text-[15px]"><Settings size={20} />{t.settings}</button>
          <div className="mt-4 rounded-3xl p-4 text-white overflow-hidden" style={{ background: `linear-gradient(135deg, ${theme.p}, #111827)` }}>
            <div className="flex items-center gap-1.5 text-sm font-bold"><ShieldCheck size={17} />Blockchain himoya</div>
            <p className="text-[13px] leading-relaxed mt-2 opacity-90">Har bir xabar o‘rgimchak to‘ri tugunlarida shifrlanadi.</p>
            <button onClick={() => setView('arch')} className="mt-3 bg-white text-black text-sm font-bold px-3 py-2 rounded-xl">Arxitekturani ko‘rish</button>
          </div>
        </nav>

        {/* MAIN */}
        <main className="flex-1 min-w-0 pb-24 md:pb-6">
          {view === 'chats' && (
            <div className="flex items-start gap-4 p-3 sm:p-4">
              {/* chat list */}
              <aside className="w-full lg:w-[330px] shrink-0 rounded-[24px] border overflow-hidden" style={{ background: dark ? '#14201a' : '#fff', borderColor: dark ? '#2a3a2f' : '#e2e9e2' }}>
                <div className="p-4 pb-3"><h1 className="text-[22px] font-extrabold">{t.chats}</h1>
                  <div className="mt-3 flex items-center gap-2 rounded-full px-3 py-2.5" style={{ background: dark ? '#18251d' : '#f1f5f1' }}><Search size={17} className="opacity-60 shrink-0" /><input value={search} onChange={e => setSearch(e.target.value)} placeholder={t.search} className="bg-transparent outline-none w-full text-sm" aria-label="Suhbatlarda qidiruv" /></div>
                </div>
                <div className="px-2 pb-2">
                  <div className="px-2 py-1.5 text-xs font-bold uppercase tracking-wide opacity-60">{t.pinned}</div>
                  {filteredChats.map(c => (
                    <button key={c.id} onClick={() => { setSelected(c.id); setReplyTo(null); }} className="w-full flex gap-3 items-center p-2.5 rounded-2xl text-left hover:bg-black/5" style={{ background: selected === c.id ? `${theme.p}14` : 'transparent' }}>
                      <span className="relative shrink-0"><span className="w-12 h-12 rounded-full grid place-items-center text-white font-extrabold text-lg" style={{ background: c.grad }}>{c.name[0]}</span>{c.online && <span className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 bg-green-500 border-2 border-white rounded-full" />}</span>
                      <span className="min-w-0 flex-1"><span className="flex justify-between gap-2"><b className="text-[15px] [overflow-wrap:anywhere]">{c.name}</b><span className="text-xs opacity-50 shrink-0">{c.time}</span></span><span className="block text-[13px] opacity-65 truncate">{c.last}</span></span>
                      {c.unread > 0 && <span className="shrink-0 min-w-[22px] h-[22px] px-1 rounded-full grid place-items-center text-xs font-bold text-white" style={{ background: theme.p }}>{c.unread}</span>}
                    </button>
                  ))}
                  {filteredChats.length === 0 && <p className="p-4 text-sm opacity-70">Hech narsa topilmadi.</p>}
                </div>
              </aside>

              {/* chat window */}
              <section className="hidden lg:flex flex-col flex-1 min-w-0 rounded-[24px] border overflow-hidden" style={{ background: chatBg, borderColor: dark ? '#2a3a2f' : '#e2e9e2', minHeight: 620 }}>
                <div className="flex items-center gap-3 px-4 py-3 border-b" style={{ background: dark ? '#14201a' : '#fff' }}>
                  <span className="relative"><span className="w-11 h-11 rounded-full grid place-items-center text-white font-extrabold" style={{ background: selChat.grad }}>{selChat.name[0]}</span>{selChat.online && <span className="absolute -bottom-0.5 -right-0.5 w-3 h-3 bg-green-500 border-2 border-white rounded-full" />}</span>
                  <div className="min-w-0"><b className="block [overflow-wrap:anywhere]">{selChat.name}</b><span className="text-xs opacity-60">{selChat.online ? t.online : selChat.role}</span></div>
                  <div className="ml-auto flex gap-1.5">
                    <button onClick={() => startCall(selChat.name, 'Audio', selChat.grad)} className="w-10 h-10 rounded-full grid place-items-center border" aria-label="Audio qo‘ng‘iroq"><Phone size={18} /></button>
                    <button onClick={() => startCall(selChat.name, 'Video', selChat.grad)} className="w-10 h-10 rounded-full grid place-items-center border" aria-label="Video qo‘ng‘iroq"><Video size={18} /></button>
                    <button onClick={() => showToast('Suhbat haqida ma’lumot ochildi')} className="w-10 h-10 rounded-full grid place-items-center border" aria-label="Batafsil"><MoreHorizontal size={18} /></button>
                  </div>
                </div>
                <div className="flex-1 overflow-y-auto p-4 space-y-3" style={{ maxHeight: 520 }}>
                  {curMsgs.map(m => (
                    <div key={m.id} className={`flex ${m.from === 'me' ? 'justify-end' : 'justify-start'}`}>
                      <div className={`max-w-[82%] rounded-[20px] px-3.5 py-2.5 shadow-sm chat-bubble ${m.from === 'me' ? 'text-white rounded-br-md' : 'rounded-bl-md'}`} style={{ background: m.from === 'me' ? theme.p : dark ? '#1d2b22' : '#fff' }}>
                        {m.replyTo && <div className="text-xs opacity-75 border-l-2 pl-2 mb-1 [overflow-wrap:anywhere]">Javob: {m.replyTo}</div>}
                        {m.sticker ? <div className="text-[26px] font-extrabold font-logo">{m.text}</div> : <p className="text-[15px] leading-relaxed">{m.text}</p>}
                        <div className="flex items-center gap-2 mt-1.5 text-[11px] opacity-80"><Lock size={11} />Blockchain bilan himoyalangan<span>{m.time}</span>{m.from === 'me' && <CheckCheck size={14} />}</div>
                        <div className="flex gap-1.5 mt-2">
                          <button onClick={() => setMessages(prev => ({ ...prev, [selected]: prev[selected].map(x => x.id === m.id ? { ...x, liked: !x.liked, likes: x.liked ? x.likes - 1 : x.likes + 1 } : x) }))} className="flex items-center gap-1 text-xs font-bold px-2 py-1 rounded-full bg-black/10"><Heart size={13} fill={m.liked ? '#ef4444' : 'none'} color={m.liked ? '#ef4444' : 'currentColor'} />{m.likes}</button>
                          <button onClick={() => setReplyTo(m)} className="flex items-center gap-1 text-xs font-bold px-2 py-1 rounded-full bg-black/10"><Reply size={13} />Javob</button>
                        </div>
                      </div>
                    </div>
                  ))}
                  <div ref={chatEnd} />
                </div>
                {replyTo && <div className="mx-4 mb-2 flex justify-between items-center rounded-xl px-3 py-2 text-sm" style={{ background: `${theme.p}1a` }}><span className="truncate">Javob berilmoqda: {replyTo.text}</span><button onClick={() => setReplyTo(null)} aria-label="Javobni bekor qilish"><X size={16} /></button></div>}
                {showAttach && <div className="mx-4 mb-2 flex flex-wrap gap-2">{[['Rasm', ImageIcon], ['Hujjat', FileText], ['Joylashuv', MapPin]].map(([label, Icon]: any) => (<button key={label} onClick={() => sendMessage(`${label} biriktirildi`)} className="flex items-center gap-2 px-3 py-2 rounded-full border text-sm font-semibold bg-white"><Icon size={16} />{label}</button>))}</div>}
                {showStickers && <div className="mx-4 mb-2 p-3 rounded-2xl bg-white border flex flex-wrap gap-2">{['Rahmat!', 'Zo‘r!', 'Salom!', 'Tabriklayman!', 'Ha!', 'Kelishdik', '❤️', '🔥', '👏'].map(s => (<button key={s} onClick={() => sendMessage(s, { sticker: true })} className="px-3 py-2 rounded-full font-bold text-sm border hover:bg-black/5">{s}</button>))}</div>}
                <div className="p-3" style={{ background: dark ? '#14201a' : '#fff' }}>
                  {recording && <div className="flex items-center gap-2 mb-2 text-red-600 font-bold text-sm"><span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse" />Ovoz yozilmoqda • 0:{String(recSec).padStart(2, '0')}<button onClick={() => { setRecording(false); sendMessage('', { voice: true }); }} className="ml-auto px-3 py-1 rounded-full bg-red-500 text-white text-xs">Tugatish</button></div>}
                  <div className="flex items-end gap-2">
                    <button onClick={() => setShowAttach(v => !v)} className="w-10 h-10 shrink-0 rounded-full grid place-items-center border" aria-label="Biriktirish"><Paperclip size={18} /></button>
                    <button onClick={() => setShowStickers(v => !v)} className="w-10 h-10 shrink-0 rounded-full grid place-items-center border" aria-label="Stikerlar"><Sticker size={18} /></button>
                    <textarea value={input} onChange={e => setInput(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(input); } }} placeholder={t.write} rows={1} className="flex-1 resize-none rounded-2xl px-3.5 py-2.5 outline-none border text-[15px]" style={{ background: dark ? '#18251d' : '#f6f8f6' }} />
                    <button onClick={() => { if (recording) { setRecording(false); sendMessage('', { voice: true }); } else setRecording(true); }} className="w-10 h-10 shrink-0 rounded-full grid place-items-center text-white" style={{ background: recording ? '#ef4444' : theme.p }} aria-label="Ovozli xabar"><Mic size={18} /></button>
                    <button onClick={() => sendMessage(input)} className="w-10 h-10 shrink-0 rounded-full grid place-items-center text-white" style={{ background: theme.p2, color: '#111' }} aria-label={t.send}><Send size={18} /></button>
                  </div>
                </div>
              </section>

              {/* mobile chat fallback */}
              <section className="lg:hidden w-full rounded-[24px] border p-4" style={{ background: dark ? '#14201a' : '#fff' }}>
                <b>{selChat.name}</b><p className="text-sm opacity-70 mt-1">{curMsgs[curMsgs.length - 1]?.text}</p>
                <div className="flex gap-2 mt-3"><input value={input} onChange={e => setInput(e.target.value)} placeholder={t.write} className="flex-1 rounded-full border px-4 py-2.5 outline-none" /><button onClick={() => sendMessage(input)} className="w-11 h-11 rounded-full grid place-items-center text-white shrink-0" style={{ background: theme.p }} aria-label={t.send}><Send size={18} /></button></div>
              </section>

              {/* right panel */}
              <aside className="hidden xl:block w-[270px] shrink-0 space-y-4">
                <div className="rounded-[24px] border p-4" style={{ background: dark ? '#14201a' : '#fff', borderColor: dark ? '#2a3a2f' : '#e2e9e2' }}>
                  <div className="flex justify-between items-center"><b>{t.storiesTitle}</b><button onClick={() => setView('stories')} className="text-sm font-bold" style={{ color: theme.p }}>Barchasi</button></div>
                  <div className="flex gap-3 mt-3 overflow-x-auto no-scrollbar">{STORIES.map((s, i) => (<button key={s.id} onClick={() => setStoryIdx(i)} className="shrink-0 text-center"><span className="w-[58px] h-[58px] rounded-full p-[3px] grid place-items-center" style={{ background: `conic-gradient(${theme.p},${theme.p2},${theme.p})` }}><span className="w-[50px] h-[50px] rounded-full grid place-items-center text-white font-extrabold" style={{ background: s.grad }}>{s.name[0]}</span></span><span className="block text-[11px] mt-1 w-[58px] truncate">{s.name}</span></button>))}</div>
                </div>
                <div className="rounded-[24px] border p-4" style={{ background: dark ? '#14201a' : '#fff', borderColor: dark ? '#2a3a2f' : '#e2e9e2' }}>
                  <b>{t.active}</b>
                  {CHATS.slice(0, 5).map(c => (<div key={c.id} className="flex items-center gap-3 mt-3"><span className="relative"><span className="w-10 h-10 rounded-full grid place-items-center text-white font-bold" style={{ background: c.grad }}>{c.name[0]}</span>{c.online && <span className="absolute -bottom-0.5 -right-0.5 w-3 h-3 bg-green-500 border-2 border-white rounded-full" />}</span><div className="min-w-0"><b className="block text-sm truncate">{c.name}</b><span className="text-xs opacity-60">{c.online ? t.online : 'yaqinda edi'}</span></div><button onClick={() => { setSelected(c.id); }} className="ml-auto text-xs font-bold px-2.5 py-1.5 rounded-full border">Chat</button></div>))}
                </div>
                <div className="rounded-[24px] border p-4" style={{ background: dark ? '#14201a' : '#fff', borderColor: dark ? '#2a3a2f' : '#e2e9e2' }}>
                  <b className="flex items-center gap-1.5"><Flame size={17} className="text-orange-500" />{t.trends}</b>
                  {REELS.slice(0, 3).map(r => (<button key={r.id} onClick={() => { setReelIdx(REELS.indexOf(r)); setView('reels'); }} className="w-full flex gap-3 mt-3 text-left"><span className="w-12 h-[68px] rounded-xl shrink-0 grid place-items-center text-white" style={{ background: r.grad }}><Play size={18} /></span><span className="min-w-0"><b className="block text-sm truncate">{r.title}</b><span className="text-xs opacity-60">{r.author} • {r.likes.toLocaleString()} like</span></span></button>))}
                </div>
              </aside>
            </div>
          )}

          {view === 'feed' && (
            <div className="max-w-[760px] mx-auto p-3 sm:p-5 space-y-4">
              <h1 className="text-[26px] font-extrabold">{t.feedTitle}</h1>
              <div className="rounded-[24px] border p-4" style={{ background: dark ? '#14201a' : '#fff', borderColor: dark ? '#2a3a2f' : '#e2e9e2' }}>
                <div className="flex gap-3"><span className="w-11 h-11 rounded-full grid place-items-center text-white font-extrabold shrink-0" style={{ background: `linear-gradient(135deg,${theme.p},${theme.p2})` }}>S</span><textarea value={newPostText} onChange={e => setNewPostText(e.target.value)} placeholder="Bugun nima yangilik? O‘zbekistonga nima deysiz?" rows={2} className="flex-1 rounded-2xl border px-3.5 py-2.5 outline-none resize-none" /></div>
                <div className="flex flex-wrap items-center gap-2 mt-3"><span className="text-sm font-bold">Gradient:</span>{['linear-gradient(135deg,#0da678,#f2c94c)', 'linear-gradient(135deg,#ec4899,#f59e0b)', 'linear-gradient(135deg,#0ea5e9,#7c3aed)', 'linear-gradient(135deg,#f97316,#facc15)'].map((g, i) => (<button key={g} onClick={() => setNewPostGrad(i)} className="w-9 h-9 rounded-full border-2" style={{ background: g, borderColor: newPostGrad === i ? theme.p : 'transparent' }} aria-label={`Gradient ${i + 1}`} />))}<button onClick={createPost} className="ml-auto flex items-center gap-1.5 px-4 py-2.5 rounded-full text-white font-bold text-sm" style={{ background: theme.p }}><Plus size={17} />{t.create}</button></div>
                {savedNote && <p className="text-xs mt-2 opacity-60">{savedNote}</p>}
              </div>
              {posts.map(p => (
                <article key={p.id} className="rounded-[24px] border overflow-hidden" style={{ background: dark ? '#14201a' : '#fff', borderColor: dark ? '#2a3a2f' : '#e2e9e2' }}>
                  <div className="flex items-center gap-3 p-4 pb-3"><span className="w-11 h-11 rounded-full grid place-items-center text-white font-extrabold shrink-0" style={{ background: p.grad }}>{p.author[0]}</span><div className="min-w-0"><b className="block [overflow-wrap:anywhere]">{p.author}</b><span className="text-xs opacity-60">{p.handle} • {p.time}</span></div><button onClick={() => showToast('Post menyusi ochildi')} className="ml-auto" aria-label="Post menyusi"><MoreHorizontal size={19} /></button></div>
                  <div className="mx-4 rounded-[20px] h-[210px] sm:h-[260px] p-5 flex flex-col justify-end text-white anim-shimmer" style={{ background: p.grad }}><p className="font-extrabold text-[20px] sm:text-[24px] leading-snug [overflow-wrap:anywhere]">{p.text}</p><span className="text-xs opacity-90 mt-2">50 gram • Toshkent</span></div>
                  <div className="flex items-center gap-1 px-3 py-2.5">
                    <button onClick={() => setPosts(prev => prev.map(x => x.id === p.id ? { ...x, liked: !x.liked, likes: x.liked ? x.likes - 1 : x.likes + 1 } : x))} className="flex items-center gap-1.5 px-3 py-2 rounded-full font-bold text-sm"><Heart size={19} fill={p.liked ? '#ef4444' : 'none'} color={p.liked ? '#ef4444' : 'currentColor'} />{p.likes}</button>
                    <button onClick={() => setOpenComments(prev => ({ ...prev, [p.id]: !prev[p.id] }))} className="flex items-center gap-1.5 px-3 py-2 rounded-full font-bold text-sm"><MessageCircle size={19} />{p.comments.length}</button>
                    <button onClick={() => setPosts(prev => prev.map(x => x.id === p.id ? { ...x, saved: !x.saved } : x))} className="flex items-center gap-1.5 px-3 py-2 rounded-full font-bold text-sm"><Bookmark size={19} fill={p.saved ? theme.p : 'none'} color={p.saved ? theme.p : 'currentColor'} />{p.saved ? 'Saqlangan' : 'Saqlash'}</button>
                    <button onClick={() => showToast('Post ulashish uchun havola tayyor')} className="flex items-center gap-1.5 px-3 py-2 rounded-full font-bold text-sm ml-auto"><Share2 size={18} />Ulashish</button>
                  </div>
                  {openComments[p.id] && <div className="px-4 pb-4 space-y-2">{p.comments.map((c, i) => (<p key={i} className="text-sm rounded-2xl px-3 py-2 [overflow-wrap:anywhere]" style={{ background: dark ? '#18251d' : '#f1f5f1' }}>{c}</p>))}<div className="flex gap-2"><input value={postComment[p.id] || ''} onChange={e => setPostComment(prev => ({ ...prev, [p.id]: e.target.value }))} placeholder="Izoh yozing…" className="flex-1 rounded-full border px-4 py-2 outline-none text-sm" /><button onClick={() => { if ((postComment[p.id] || '').trim()) { setPosts(prev => prev.map(x => x.id === p.id ? { ...x, comments: [...x.comments, postComment[p.id].trim()] } : x)); setPostComment(prev => ({ ...prev, [p.id]: '' })); } }} className="px-4 rounded-full text-white font-bold text-sm" style={{ background: theme.p }}>Yuborish</button></div></div>}
                </article>
              ))}
            </div>
          )}

          {view === 'stories' && (
            <div className="p-4 sm:p-5 max-w-[1100px] mx-auto">
              <h1 className="text-[26px] font-extrabold">{t.storiesTitle}</h1>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 mt-4">{STORIES.map((s, i) => (<button key={s.id} onClick={() => setStoryIdx(i)} className="text-left rounded-[22px] overflow-hidden h-[300px] sm:h-[360px] relative p-4 flex flex-col justify-between text-white" style={{ background: s.grad }}><span className="w-11 h-11 rounded-full grid place-items-center font-extrabold border-2 border-white bg-black/20">{s.name[0]}</span><span><b className="block">{s.name}</b><span className="text-sm opacity-90">{s.tag}</span><span className="block text-sm leading-snug mt-1 [overflow-wrap:anywhere]">{s.text}</span></span></button>))}</div>
            </div>
          )}

          {view === 'reels' && (
            <div className="p-3 sm:p-5 flex justify-center">
              <div className="w-full max-w-[420px]">
                <h1 className="text-[24px] font-extrabold mb-3">Reels</h1>
                <div className="relative rounded-[28px] overflow-hidden h-[620px] max-h-[72vh] text-white p-5 flex flex-col justify-end anim-shimmer" style={{ background: REELS[reelIdx].grad }}>
                  <div className="absolute top-4 left-4 right-4 flex justify-between"><span className="px-3 py-1.5 rounded-full bg-black/30 text-sm font-bold backdrop-blur">Reels • {reelIdx + 1} / {REELS.length}</span><button onClick={() => setReelPlaying(v => !v)} className="w-10 h-10 rounded-full bg-black/30 grid place-items-center" aria-label={reelPlaying ? 'Pauza' : 'Ijro'}>{reelPlaying ? <Pause size={18} /> : <Play size={18} />}</button></div>
                  <div className="anim-float text-[64px] font-logo font-extrabold opacity-25 select-none">50</div>
                  <p className="font-extrabold text-[20px] leading-snug [overflow-wrap:anywhere]">{REELS[reelIdx].title}</p>
                  <p className="text-sm opacity-90 mt-1">{REELS[reelIdx].author}</p>
                  <p className="flex items-center gap-1.5 text-sm mt-2"><Music2 size={15} />{REELS[reelIdx].music} {reelPlaying && <span className="inline-block w-1.5 h-1.5 rounded-full bg-white animate-ping" />}</p>
                  <button onClick={() => setReelFollow(prev => ({ ...prev, [reelIdx]: !prev[reelIdx] }))} className="mt-3 self-start px-4 py-2 rounded-full font-bold text-sm" style={{ background: reelFollow[reelIdx] ? '#fff' : theme.p, color: reelFollow[reelIdx] ? '#111' : '#fff' }}>{reelFollow[reelIdx] ? 'Obuna bo‘lindim ✓' : '+ Obuna bo‘lish'}</button>
                  <div className="absolute right-3 bottom-24 flex flex-col gap-3">
                    <button onClick={() => setReelLiked(prev => ({ ...prev, [reelIdx]: !prev[reelIdx] }))} className="flex flex-col items-center gap-1"><span className="w-12 h-12 rounded-full bg-black/30 grid place-items-center"><Heart size={22} fill={reelLiked[reelIdx] ? '#ef4444' : '#fff'} color={reelLiked[reelIdx] ? '#ef4444' : '#fff'} /></span><span className="text-xs font-bold">{(REELS[reelIdx].likes + (reelLiked[reelIdx] ? 1 : 0)).toLocaleString()}</span></button>
                    <button onClick={() => setReelCommentsOpen(v => !v)} className="flex flex-col items-center gap-1"><span className="w-12 h-12 rounded-full bg-black/30 grid place-items-center"><MessageCircle size={22} /></span><span className="text-xs font-bold">{REELS[reelIdx].comments}</span></button>
                    <button onClick={() => showToast('Reels ulashildi')} className="flex flex-col items-center gap-1"><span className="w-12 h-12 rounded-full bg-black/30 grid place-items-center"><Share2 size={22} /></span><span className="text-xs font-bold">Ulashish</span></button>
                  </div>
                </div>
                <div className="flex gap-2 mt-3"><button onClick={() => setReelIdx(v => (v - 1 + REELS.length) % REELS.length)} className="flex-1 py-3 rounded-2xl border font-bold flex items-center justify-center gap-1"><ChevronUp size={18} />Oldingi</button><button onClick={() => setReelIdx(v => (v + 1) % REELS.length)} className="flex-1 py-3 rounded-2xl text-white font-bold flex items-center justify-center gap-1" style={{ background: theme.p }}>Keyingi<ChevronDown size={18} /></button></div>
                {reelCommentsOpen && <div className="mt-3 rounded-[22px] border p-4" style={{ background: dark ? '#14201a' : '#fff' }}><b>Izohlar</b><p className="text-sm mt-2 opacity-80">Malika: Juda zo‘r reels! 🔥</p><p className="text-sm mt-1 opacity-80">Sardor: 50 gram bilan barchasi tez.</p><div className="flex gap-2 mt-3"><input value={reelComment} onChange={e => setReelComment(e.target.value)} placeholder="Izoh yozing…" className="flex-1 rounded-full border px-4 py-2 outline-none text-sm" /><button onClick={() => { if (reelComment.trim()) { showToast('Izoh qo‘shildi'); setReelComment(''); } }} className="px-4 rounded-full text-white font-bold text-sm" style={{ background: theme.p }}>Yuborish</button></div></div>}
              </div>
            </div>
          )}

          {view === 'channels' && (
            <div className="p-4 sm:p-5 max-w-[1000px] mx-auto">
              <h1 className="text-[26px] font-extrabold">{t.channelsTitle}</h1>
              <div className="grid md:grid-cols-[300px_1fr] gap-4 mt-4 items-start">
                <div className="space-y-3">{CHANNELS.map(ch => (<button key={ch.id} onClick={() => setChannelId(ch.id)} className="w-full flex gap-3 p-3 rounded-[20px] border text-left" style={{ background: channelId === ch.id ? `${theme.p}14` : dark ? '#14201a' : '#fff', borderColor: dark ? '#2a3a2f' : '#e2e9e2' }}><span className="w-12 h-12 rounded-full grid place-items-center text-white font-extrabold shrink-0" style={{ background: ch.grad }}>{ch.name[0]}</span><span className="min-w-0"><b className="block [overflow-wrap:anywhere]">{ch.name}</b><span className="text-xs opacity-60">{ch.subs} obunachi</span><span className="block text-sm opacity-70 mt-0.5 [overflow-wrap:anywhere]">{ch.desc}</span></span></button>))}</div>
                <div className="rounded-[24px] border p-5" style={{ background: dark ? '#14201a' : '#fff', borderColor: dark ? '#2a3a2f' : '#e2e9e2' }}>
                  {(() => { const ch = CHANNELS.find(c => c.id === channelId)!; return (<><div className="flex items-start gap-3"><span className="w-14 h-14 rounded-full grid place-items-center text-white text-xl font-extrabold" style={{ background: ch.grad }}>{ch.name[0]}</span><div><h2 className="text-xl font-extrabold">{ch.name}</h2><p className="text-sm opacity-60">{ch.subs} obunachi • {ch.desc}</p></div><button onClick={() => { setSubs(prev => ({ ...prev, [ch.id]: !prev[ch.id] })); showToast(subs[ch.id] ? 'Kanaldan chiqildi' : 'Kanalga obuna bo‘lindi'); }} className="ml-auto px-4 py-2.5 rounded-full font-bold text-sm text-white shrink-0" style={{ background: subs[ch.id] ? '#64748b' : theme.p }}>{subs[ch.id] ? 'Obuna bo‘lindim' : 'Obuna bo‘lish'}</button></div>
                    <div className="mt-5 space-y-3">{ch.posts.map((post, i) => (<div key={i} className="rounded-2xl p-4" style={{ background: dark ? '#18251d' : '#f6f8f6' }}><p className="[overflow-wrap:anywhere]">{post}</p><div className="flex gap-2 mt-3"><button onClick={() => setChannelLikes(prev => ({ ...prev, [`${ch.id}-${i}`]: (prev[`${ch.id}-${i}`] || 0) + 1 }))} className="flex items-center gap-1.5 text-sm font-bold px-3 py-1.5 rounded-full border"><Heart size={16} />{(channelLikes[`${ch.id}-${i}`] || 0) + 24} like</button><button onClick={() => showToast('Post o‘qildi deb belgilandi')} className="flex items-center gap-1.5 text-sm font-bold px-3 py-1.5 rounded-full border"><Eye size={16} />O‘qish</button><button onClick={() => showToast('Kanal posti ulashildi')} className="flex items-center gap-1.5 text-sm font-bold px-3 py-1.5 rounded-full border"><Share2 size={16} />Ulashish</button></div></div>))}</div></>); })()}
                </div>
              </div>
            </div>
          )}

          {view === 'calls' && (
            <div className="p-4 sm:p-5 max-w-[800px] mx-auto">
              <h1 className="text-[26px] font-extrabold">{t.callsTitle}</h1>
              <div className="rounded-[24px] border mt-4 overflow-hidden" style={{ background: dark ? '#14201a' : '#fff', borderColor: dark ? '#2a3a2f' : '#e2e9e2' }}>
                {CALLS.map(c => (<div key={c.id} className="flex items-center gap-3 p-4 border-b last:border-0"><span className="w-12 h-12 rounded-full grid place-items-center text-white font-extrabold shrink-0" style={{ background: c.grad }}>{c.name[0]}</span><div className="min-w-0"><b className="block [overflow-wrap:anywhere]">{c.name}</b><span className={`text-sm ${c.missed ? 'text-red-500' : 'opacity-60'}`}>{c.missed ? 'O‘tkazib yuborilgan • ' : ''}{c.type} • {c.time} • {c.dur}</span></div><div className="ml-auto flex gap-2"><button onClick={() => startCall(c.name, 'Audio', c.grad)} className="w-10 h-10 rounded-full grid place-items-center border" aria-label="Audio qo‘ng‘iroq"><Phone size={17} /></button><button onClick={() => startCall(c.name, 'Video', c.grad)} className="w-10 h-10 rounded-full grid place-items-center text-white" style={{ background: theme.p }} aria-label="Video qo‘ng‘iroq"><Video size={17} /></button></div></div>))}
              </div>
              <button onClick={() => startCall('Azizbek', 'Video', CHATS[0].grad)} className="mt-4 w-full py-3.5 rounded-2xl text-white font-bold flex items-center justify-center gap-2" style={{ background: theme.p }}><Phone size={18} />Yangi qo‘ng‘iroq boshlash</button>
            </div>
          )}

          {view === 'arch' && (
            <div className="p-4 sm:p-5 max-w-[1100px] mx-auto">
              <h1 className="text-[26px] font-extrabold">{t.archTitle}</h1>
              <p className="opacity-70 mt-1 max-w-[720px]">Foydalanuvchi ko‘paygan sari o‘rgimchak to‘ri kengayadi: har bir yangi tugun tarmoqni tezroq va ishonchliroq qiladi.</p>
              <div className="mt-4 rounded-[24px] border p-4 sm:p-5 overflow-hidden" style={{ background: dark ? '#0f1f16' : '#0b120e', borderColor: dark ? '#2a3a2f' : '#e2e9e2' }}>
                <div className="flex flex-wrap gap-3 justify-between items-center text-white"><b className="flex items-center gap-2"><Activity size={18} className="text-yellow-300" />Jonli tarmoq</b><span className="text-sm opacity-80">Tugunlar: <b className="text-yellow-300">{nodes.length}</b> • Tezlik: {Math.max(18, 120 - nodes.length * 2)} ms</span></div>
                <svg viewBox="0 0 520 400" className="w-full h-[300px] sm:h-[360px] mt-2" role="img" aria-label="O‘rgimchak to‘ri tarmog‘i diagrammasi">
                  {nodes.map((n, i) => (<line key={`l${i}`} x1="260" y1="200" x2={n.x} y2={n.y} stroke="#f2c94c" strokeOpacity="0.35" strokeWidth="1" />))}
                  {nodes.map((n, i) => i > 0 ? <line key={`c${i}`} x1={nodes[i - 1].x} y1={nodes[i - 1].y} x2={n.x} y2={n.y} stroke="#0da678" strokeOpacity="0.35" strokeWidth="1" /> : null)}
                  {nodes.map((n, i) => (<circle key={i} cx={n.x} cy={n.y} r={n.r} fill={i % 3 === 0 ? '#f2c94c' : '#0da678'}><animate attributeName="r" values={`${n.r};${n.r + 2};${n.r}`} dur="2.5s" repeatCount="indefinite" /></circle>))}
                  <circle cx="260" cy="200" r="42" fill="#0da678" /><circle cx="260" cy="200" r="52" fill="none" stroke="#f2c94c" strokeWidth="2" strokeDasharray="6 6" />
                  <text x="260" y="196" textAnchor="middle" fill="#fff" fontWeight="800" fontSize="22">50</text><text x="260" y="218" textAnchor="middle" fill="#fff" fontSize="11">gram server</text>
                </svg>
                <div className="rounded-2xl bg-white/10 text-white p-4">
                  <div className="flex justify-between font-bold"><span>Foydalanuvchilar</span><span className="text-yellow-300">{fmtUsers(users)}</span></div>
                  <input type="range" min={1000} max={10000000} step={1000} value={users} onChange={e => setUsers(Number(e.target.value))} className="w-full mt-3 accent-[#f2c94c]" aria-label="Foydalanuvchilar soni" />
                  <div className="flex justify-between text-xs opacity-70"><span>1 000</span><span>10 000 000</span></div>
                  <div className="grid grid-cols-3 gap-2 mt-3 text-center"><div className="rounded-xl bg-white/10 py-2"><b className="block">{nodes.length}</b><span className="text-xs opacity-80">tugun</span></div><div className="rounded-xl bg-white/10 py-2"><b className="block">{(users / 1000).toFixed(0)}K so‘rov</b><span className="text-xs opacity-80">soniya</span></div><div className="rounded-xl bg-white/10 py-2"><b className="block">99.99%</b><span className="text-xs opacity-80">ishonchlilik</span></div></div>
                </div>
              </div>
              <div className="grid md:grid-cols-3 gap-4 mt-4">
                {[{ icon: GitBranch, title: 'GitHub', desc: 'Kod, versiya va CI/CD. Har bir o‘zgarish avtomatik tekshiriladi.', grad: 'linear-gradient(135deg,#111827,#4b5563)' }, { icon: Database, title: 'TiDB Cloud', desc: 'Taqsimlangan SQL baza. Avtomatik masshtab, global replikatsiya.', grad: 'linear-gradient(135deg,#0ea5e9,#6366f1)' }, { icon: Cloud, title: 'Cloudflare', desc: 'Workers, R2, CDN, DDoS himoya. Butun dunyoda 300+ nuqta.', grad: 'linear-gradient(135deg,#f59e0b,#f97316)' }].map(c => (
                  <div key={c.title} className="rounded-[24px] border p-5" style={{ background: dark ? '#14201a' : '#fff', borderColor: dark ? '#2a3a2f' : '#e2e9e2' }}><span className="w-12 h-12 rounded-2xl grid place-items-center text-white" style={{ background: c.grad }}><c.icon size={22} /></span><h3 className="font-extrabold text-lg mt-3">{c.title}</h3><p className="text-sm opacity-70 leading-relaxed mt-1">{c.desc}</p></div>
                ))}
              </div>
              <div className="rounded-[24px] border p-5 mt-4" style={{ background: dark ? '#14201a' : '#fff', borderColor: dark ? '#2a3a2f' : '#e2e9e2' }}>
                <h3 className="font-extrabold text-lg">Deploy qadamlari</h3>
                <ol className="mt-3 space-y-3">{['1. GitHub repo yaratish', '2. TiDB Cloud cluster ulash', '3. Cloudflare Workers sozlash', '4. Blockchain shifrlash yoqish'].map((s, i) => (<li key={s} className="flex items-center gap-3"><span className="w-8 h-8 rounded-full grid place-items-center text-white font-bold shrink-0" style={{ background: theme.p }}>{i + 1}</span><span className="font-semibold">{s}</span><Check size={18} className="ml-auto text-green-500" /></li>))}</ol>
                <button onClick={() => showToast('Deploy rejasi tayyor: GitHub → TiDB → Cloudflare')} className="mt-4 px-4 py-2.5 rounded-full text-white font-bold text-sm" style={{ background: theme.p }}>Deploy rejasini ko‘rish</button>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* MOBILE BOTTOM NAV */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-30 border-t px-2 py-2 flex justify-around" style={{ background: dark ? '#0b120e' : '#fff' }} aria-label="Mobil menyu">
        {navItems.slice(0, 5).map(it => (<button key={it.key} onClick={() => setView(it.key)} className="flex flex-col items-center gap-0.5 text-[11px] font-bold min-w-[56px] py-1" style={{ color: view === it.key ? theme.p : undefined }}><it.icon size={21} />{it.label}</button>))}
        <button onClick={() => setSettingsOpen(true)} className="flex flex-col items-center gap-0.5 text-[11px] font-bold min-w-[56px] py-1"><Settings size={21} />{t.settings}</button>
      </nav>

      {/* SETTINGS DRAWER */}
      {settingsOpen && (
        <div className="fixed inset-0 z-50 overflow-y-auto pt-[max(1rem,var(--safe-area-inset-top))] pb-6 bg-black/50" onClick={() => setSettingsOpen(false)}>
          <div className="min-h-full flex items-stretch justify-end" onClick={e => e.stopPropagation()}>
            <div className="w-full max-w-[420px] ml-auto rounded-l-[28px] p-5 overflow-y-auto" style={{ background: dark ? '#14201a' : '#fff' }}>
              <div className="flex justify-between items-center"><h2 className="text-[22px] font-extrabold">{t.settings}</h2><button onClick={() => setSettingsOpen(false)} className="w-9 h-9 rounded-full grid place-items-center border" aria-label="Sozlamalarni yopish"><X size={18} /></button></div>
              <p className="text-sm font-bold mt-6 mb-2">Mavzu</p>
              <div className="grid grid-cols-3 gap-2">{THEMES.map((th, i) => (<button key={th.name} onClick={() => setThemeIdx(i)} className="rounded-2xl border p-2 text-left" style={{ borderColor: themeIdx === i ? theme.p : dark ? '#2a3a2f' : '#e2e9e2', background: themeIdx === i ? `${th.p}14` : 'transparent' }}><span className="block h-8 rounded-xl" style={{ background: `linear-gradient(135deg,${th.p},${th.p2})` }} /><span className="block text-xs font-bold mt-1.5">{th.name}</span>{themeIdx === i && <span className="text-xs font-bold" style={{ color: theme.p }}>✓ Tanlandi</span>}</button>))}</div>
              <div className="flex items-center justify-between mt-5"><span className="font-bold">Yorug‘ / Qorong‘u rejim</span><button onClick={() => setDark(v => !v)} className="w-14 h-8 rounded-full relative" style={{ background: dark ? theme.p : '#cbd5cf' }} aria-label="Rejimni almashtirish"><span className="absolute top-1 w-6 h-6 rounded-full bg-white shadow transition-all" style={{ left: dark ? 28 : 4 }} /></button></div>
              <p className="text-sm text-center mt-1 opacity-70">{dark ? 'Qorong‘u rejim yoqilgan' : 'Yorug‘ rejim yoqilgan'}</p>
              <p className="font-bold mt-5">Shrift o‘lchami: {fontSize === 0 ? 'Kichik' : fontSize === 1 ? 'O‘rta' : 'Katta'}</p>
              <input type="range" min={0} max={2} step={1} value={fontSize} onChange={e => setFontSize(Number(e.target.value))} className="w-full mt-2" aria-label="Shrift o‘lchami" />
              <div className="flex justify-between text-xs opacity-60"><span>Kichik</span><span>O‘rta</span><span>Katta</span></div>
              <p className="font-bold mt-5 mb-2">Chat fon rangi</p>
              <div className="flex gap-2 flex-wrap">{CHAT_BGS.map(c => (<button key={c} onClick={() => setChatBg(c)} className="w-11 h-11 rounded-full border-2" style={{ background: c, borderColor: chatBg === c ? theme.p : '#ddd' }} aria-label={`Chat foni ${c}`} />))}</div>
              <p className="font-bold mt-6 mb-2">Maxfiylik</p>
              <div className="space-y-2">{([['lastSeen', 'Oxirgi ko‘rilgan'], ['read', 'O‘qilganlik belgisi'], ['blockchain', 'Blockchain shifrlash']] as const).map(([k, label]) => (<div key={k} className="flex justify-between items-center rounded-2xl border px-3.5 py-3"><span className="font-semibold text-sm">{label}</span><button onClick={() => setPrivacy(p => ({ ...p, [k]: !p[k] }))} className="w-12 h-7 rounded-full relative shrink-0" style={{ background: privacy[k] ? theme.p : '#cbd5cf' }} aria-label={label}><span className="absolute top-0.5 w-6 h-6 rounded-full bg-white shadow" style={{ left: privacy[k] ? 22 : 2 }} /></button></div>))}</div>
              <p className="font-bold mt-5 mb-2">Bildirishnomalar</p>
              <div className="space-y-2">{([['sound', 'Ovozli bildirishnoma'], ['preview', 'Xabar oldindan ko‘rinishi'], ['stories', 'Hikoyalar haqida xabar']] as const).map(([k, label]) => (<div key={k} className="flex justify-between items-center rounded-2xl border px-3.5 py-3"><span className="font-semibold text-sm">{label}</span><button onClick={() => setNotif(p => ({ ...p, [k]: !p[k] }))} className="w-12 h-7 rounded-full relative shrink-0" style={{ background: notif[k] ? theme.p : '#cbd5cf' }} aria-label={label}><span className="absolute top-0.5 w-6 h-6 rounded-full bg-white shadow" style={{ left: notif[k] ? 22 : 2 }} /></button></div>))}</div>
              <p className="font-bold mt-5 mb-2">Til</p>
              <div className="grid grid-cols-3 gap-2">{([['uz', 'O‘zbek'], ['ru', 'Русский'], ['en', 'English']] as const).map(([code, label]) => (<button key={code} onClick={() => setLang(code)} className="py-2.5 rounded-xl border font-bold text-sm" style={{ borderColor: lang === code ? theme.p : dark ? '#2a3a2f' : '#e2e9e2', background: lang === code ? `${theme.p}14` : 'transparent' }}>{label}</button>))}</div>
              <button onClick={() => { setSettingsOpen(false); showToast('Sozlamalar qo‘llanildi'); }} className="w-full mt-6 py-3.5 rounded-2xl text-white font-bold" style={{ background: theme.p }}>Saqlash va yopish</button>
            </div>
          </div>
        </div>
      )}

      {/* STORY VIEWER */}
      {storyIdx !== null && (
        <div className="fixed inset-0 z-50 overflow-y-auto pt-[max(1rem,var(--safe-area-inset-top))] pb-6 bg-black/90 text-white">
          <div className="min-h-full flex items-center justify-center px-3">
            <div className="w-full max-w-[420px] relative rounded-[28px] overflow-hidden h-[640px] max-h-[calc(100dvh-var(--safe-area-inset-top)-6rem)] p-5 flex flex-col" style={{ background: STORIES[storyIdx].grad }}>
              <div className="flex gap-1.5">{STORIES.map((_, i) => (<div key={i} className="flex-1 h-1 rounded-full bg-white/30 overflow-hidden"><div className={`h-full bg-white ${i < storyIdx ? 'w-full' : i === storyIdx ? 'story-progress' : 'w-0'}`} /></div>))}</div>
              <div className="flex items-center gap-2 mt-4"><span className="w-10 h-10 rounded-full grid place-items-center font-extrabold bg-black/25 border border-white">{STORIES[storyIdx].name[0]}</span><b>{STORIES[storyIdx].name}</b><span className="text-sm opacity-80">• 12 daq</span><button onClick={() => setStoryIdx(null)} className="ml-auto w-9 h-9 rounded-full bg-black/30 grid place-items-center" aria-label="Hikoyani yopish"><X size={18} /></button></div>
              <div className="flex-1 flex flex-col justify-center"><p className="text-[28px] font-extrabold leading-tight [overflow-wrap:anywhere]">{STORIES[storyIdx].text}</p><p className="mt-3 text-lg opacity-90">{STORIES[storyIdx].tag}</p></div>
              <div className="flex gap-2"><button onClick={() => setStoryIdx(v => v !== null && v > 0 ? v - 1 : v)} className="w-11 h-11 rounded-full bg-black/30 grid place-items-center shrink-0" aria-label="Oldingi hikoya"><ChevronLeft size={20} /></button><input value={storyReply} onChange={e => setStoryReply(e.target.value)} placeholder="Javob yozing…" className="flex-1 min-w-0 rounded-full bg-black/30 px-4 py-2.5 outline-none placeholder:text-white/70" /><button onClick={() => setStoryLiked(p => ({ ...p, [storyIdx]: !p[storyIdx] }))} className="w-11 h-11 rounded-full bg-black/30 grid place-items-center shrink-0" aria-label="Hikoyaga like"><Heart size={20} fill={storyLiked[storyIdx] ? '#ef4444' : 'none'} color={storyLiked[storyIdx] ? '#ef4444' : '#fff'} /></button><button onClick={() => { if (storyReply.trim()) { showToast('Hikoyaga javob yuborildi'); setStoryReply(''); } }} className="w-11 h-11 rounded-full bg-white text-black grid place-items-center shrink-0" aria-label="Javob yuborish"><Send size={18} /></button><button onClick={() => setStoryIdx(v => v !== null && v < STORIES.length - 1 ? v + 1 : v)} className="w-11 h-11 rounded-full bg-black/30 grid place-items-center shrink-0" aria-label="Keyingi hikoya"><ChevronRight size={20} /></button></div>
            </div>
          </div>
        </div>
      )}

      {/* CALL OVERLAY */}
      {activeCall && (
        <div className="fixed inset-0 z-50 overflow-y-auto pt-[max(1rem,var(--safe-area-inset-top))] pb-6 bg-black/90 text-white">
          <div className="min-h-full flex items-center justify-center px-3">
            <div className="w-full max-w-[420px] rounded-[28px] overflow-hidden p-6 text-center" style={{ background: `linear-gradient(180deg, ${activeCall.grad}, #111827)` }}>
              <span className="relative inline-block mx-auto"><span className="w-28 h-28 rounded-full grid place-items-center text-4xl font-extrabold mx-auto" style={{ background: activeCall.grad }}>{activeCall.name[0]}</span><span className="absolute inset-0 pulse-ring rounded-full" /></span>
              <h2 className="text-2xl font-extrabold mt-5">{activeCall.name}</h2><p className="opacity-80 mt-1">{activeCall.type} qo‘ng‘iroq • {fmtTime(callSec)}</p>
              <p className="text-xs mt-2 opacity-60 flex items-center justify-center gap-1"><Lock size={12} />Blockchain bilan himoyalangan</p>
              <div className="flex justify-center gap-3 mt-8"><button onClick={() => setMuted(v => !v)} className={`w-14 h-14 rounded-full grid place-items-center ${muted ? 'bg-red-500' : 'bg-white/20'}`} aria-label="Mikrofon">{muted ? <VolumeX size={22} /> : <Volume2 size={22} />}</button><button onClick={() => setVideoOff(v => !v)} className={`w-14 h-14 rounded-full grid place-items-center ${videoOff ? 'bg-red-500' : 'bg-white/20'}`} aria-label="Video">{videoOff ? <Video size={22} /> : <EyeOff size={22} />}</button><button onClick={() => { setActiveCall(null); showToast('Qo‘ng‘iroq yakunlandi'); }} className="w-14 h-14 rounded-full bg-red-500 grid place-items-center" aria-label="Qo‘ng‘iroqni tugatish"><PhoneOff size={22} /></button></div>
              <p className="text-sm mt-4 opacity-70">{muted ? 'Mikrofon o‘chirilgan' : 'Mikrofon yoqilgan'} • {videoOff ? 'Video o‘chirilgan' : 'Video yoqilgan'}</p>
            </div>
          </div>
        </div>
      )}

      {toast && <div className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-[60] px-4 py-3 rounded-full text-white text-sm font-bold shadow-2xl max-w-[calc(100vw-32px)] text-center [overflow-wrap:anywhere]" style={{ background: '#111827' }}>{toast}</div>}
    </div>
  );
}
