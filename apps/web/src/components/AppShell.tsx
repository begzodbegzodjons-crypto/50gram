import { useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Bell,
  ContactRound,
  Home,
  Images,
  LogOut,
  Megaphone,
  Menu,
  MessageCircle,
  Radio,
  Moon,
  PlayCircle,
  RotateCcw,
  Search,
  Sun,
  User as UserIcon,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useApp } from '@/store/AppContext';
import { isDemoMode } from '@/lib/api';
import { Avatar, IconButton } from './common';
import { RightPanel } from './RightPanel';

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'Chatlar', icon: MessageCircle, end: true },
  { to: '/contacts', label: 'Kontaktlar', icon: ContactRound },
  { to: '/feed', label: 'Lenta', icon: Home },
  { to: '/reels', label: 'Reels', icon: PlayCircle },
  { to: '/stories', label: 'Hikoyalar', icon: Images },
  { to: '/notifications', label: 'Bildirishnomalar', icon: Bell },
  { to: '/live', label: 'Jonli efir', icon: Radio },
  { to: '/channels', label: 'Kanallar', icon: Megaphone },
  { to: '/profile', label: 'Profil', icon: UserIcon },
];

/** Mobil pastki navigatsiyada qisqa, bir qatorga sig'adigan nomlar. */
const MOBILE_ITEMS = ['/', '/contacts', '/reels', '/live', '/profile']
  .map((path) => NAV_ITEMS.find((item) => item.to === path))
  .filter((item): item is NavItem => Boolean(item));

export function AppShell() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const {
    user,
    chats,
    notifications,
    theme,
    setTheme,
    searchQuery,
    setSearchQuery,
    logout,
    resetDemo,
  } = useApp();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);

  const unreadChats = chats.reduce((sum, chat) => sum + chat.unreadCount, 0);
  const unreadNotifications = notifications.filter((notification) => !notification.isRead).length;
  const isDetail = /^\/(chats|u)\/.+/.test(pathname);

  const titleForPath = () => {
    if (pathname.startsWith('/chats')) return 'Chatlar';
    if (pathname.startsWith('/contacts')) return 'Kontaktlar';
    if (pathname === '/feed') return 'Lenta';
    if (pathname === '/reels') return 'Reels';
    if (pathname === '/stories') return 'Hikoyalar';
    if (pathname === '/notifications') return 'Bildirishnomalar';
    if (pathname === '/live') return 'Jonli efir';
    if (pathname === '/channels') return 'Kanallar';
    if (pathname.startsWith('/u/')) return 'Profil';
    return 'Profil';
  };
  const subtitleForPath = () => {
    if (pathname.startsWith('/chats')) return 'Suhbatlaringiz bir joyda';
    if (pathname.startsWith('/contacts')) return "Odamlarni ism yoki telefon bo'yicha toping";
    if (pathname === '/feed') return "Do'stlaringizning yangiliklari";
    if (pathname === '/reels') return 'Qisqa videolar, katta taassurot';
    if (pathname === '/stories') return "24 soat ichida yo'qoladi";
    if (pathname === '/live') return 'Efiringizni boshqaring';
    if (pathname === '/channels') return 'Kanallaringiz bir joyda';
    return '50gramga xush kelibsiz';
  };

  const doLogout = () => {
    logout();
    setUserMenuOpen(false);
    setDrawerOpen(false);
    navigate('/auth', { replace: true });
  };

  const themeButton = (
    <IconButton
      label={theme === 'dark' ? "Yorug' rejimga o'tish" : "Qorong'u rejimga o'tish"}
      onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
    >
      {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
    </IconButton>
  );

  return (
    <div className="app-shell">
      <aside className="sidebar" aria-label="Asosiy navigatsiya">
        <NavLink to="/" className="brand" aria-label="50gram bosh sahifa">
          <span className="logo-mark">50</span>
          <span className="text-gradient">gram</span>
        </NavLink>

        <div className="sidebar-search">
          <Search size={16} aria-hidden="true" />
          <input
            className="input"
            value={searchQuery}
            onChange={(event) => {
              setSearchQuery(event.target.value);
              if (pathname !== '/') navigate('/');
            }}
            placeholder="Ism, telefon yoki chat..."
            aria-label="Foydalanuvchi yoki chat qidirish"
          />
        </div>

        <nav className="side-nav">
          {NAV_ITEMS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
            >
              <item.icon size={19} />
              <span>{item.label}</span>
              {item.to === '/' && unreadChats ? <span className="badge nav-count">{unreadChats}</span> : null}
              {item.to === '/notifications' && unreadNotifications ? (
                <span className="badge nav-count">{unreadNotifications}</span>
              ) : null}
            </NavLink>
          ))}
        </nav>

        <div className="sidebar-footer">
          <button
            type="button"
            onClick={() => navigate(`/u/${user?.id ?? 'me'}`)}
            aria-label="Mening profilim"
          >
            <Avatar src={user?.avatarUrl} name={user?.displayName ?? 'Foydalanuvchi'} size="sm" online />
          </button>
          <button
            type="button"
            className="user-meta col"
            onClick={() => setUserMenuOpen((open) => !open)}
            aria-expanded={userMenuOpen}
            style={{ textAlign: 'left', cursor: 'pointer' }}
          >
            <span className="small strong truncate">{user?.displayName ?? 'Foydalanuvchi'}</span>
            <span className="tiny muted truncate">@{user?.username ?? 'user'}</span>
          </button>
          {themeButton}
          {userMenuOpen ? (
            <div className="popover popover-menu user-menu">
              <button type="button" onClick={() => { navigate('/profile'); setUserMenuOpen(false); }}>
                <UserIcon size={15} /> Mening profilim
              </button>
              {isDemoMode() ? (
                <button type="button" onClick={() => { void resetDemo(); setUserMenuOpen(false); }}>
                  <RotateCcw size={15} /> Demoni tiklash
                </button>
              ) : null}
              <button type="button" className="danger" onClick={doLogout}>
                <LogOut size={15} /> Chiqish
              </button>
            </div>
          ) : null}
        </div>
      </aside>

      <div className="main-column">
        <header className="topbar">
          <IconButton label="Menyu" className="menu-toggle" onClick={() => setDrawerOpen(true)}>
            <Menu size={20} />
          </IconButton>
          {isDetail ? (
            <IconButton label="Orqaga" onClick={() => navigate(-1)}>
              <span aria-hidden="true" style={{ fontSize: 20, lineHeight: 1 }}>←</span>
            </IconButton>
          ) : null}
          <div className="grow">
            <h1>{titleForPath()}</h1>
            <div className="page-subtitle">{subtitleForPath()}</div>
          </div>
          <div className="topbar-search sidebar-search">
            <Search size={15} aria-hidden="true" />
            <input
              className="input"
              value={searchQuery}
              onChange={(event) => {
                setSearchQuery(event.target.value);
                if (pathname !== '/') navigate('/');
              }}
              placeholder="Ism, telefon yoki chat..."
              aria-label="Umumiy qidirish"
            />
          </div>
          <IconButton
            label="Bildirishnomalar"
            onClick={() => navigate('/notifications')}
            className="tooltip"
          >
            <Bell size={18} />
          </IconButton>
          {unreadNotifications ? <span className="badge" style={{ marginLeft: -12 }}>{unreadNotifications}</span> : null}
          <span className="topbar-theme">{themeButton}</span>
        </header>

        <main className="main-content">
          <Outlet />
        </main>
      </div>

      <RightPanel />

      <nav className="mobile-nav" aria-label="Mobil navigatsiya">
        {MOBILE_ITEMS.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) => (isActive ? 'active' : '')}
          >
            <item.icon size={20} />
            <span>{item.label}</span>
          </NavLink>
        ))}
        <button type="button" onClick={() => setDrawerOpen(true)} aria-label="Ko'proq">
          <Menu size={20} />
          <span>Ko'proq</span>
        </button>
      </nav>

      {drawerOpen ? (
        <div className="mobile-drawer" onMouseDown={(event) => { if (event.target === event.currentTarget) setDrawerOpen(false); }}>
          <div className="mobile-drawer-inner">
            <div className="spread">
              <NavLink to="/" className="brand" onClick={() => setDrawerOpen(false)}>
                <span className="logo-mark">50</span>
                <span className="text-gradient">gram</span>
              </NavLink>
              <IconButton label="Yopish" onClick={() => setDrawerOpen(false)}><X size={18} /></IconButton>
            </div>
            <div className="sidebar-search drawer-search">
              <Search size={16} aria-hidden="true" />
              <input
                className="input"
                value={searchQuery}
                onChange={(event) => {
                  setSearchQuery(event.target.value);
                  if (pathname !== '/') navigate('/');
                }}
                placeholder="Chatlarni qidirish..."
                aria-label="Chatlarni qidirish"
              />
            </div>
            <nav className="side-nav">
              {NAV_ITEMS.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
                  onClick={() => setDrawerOpen(false)}
                >
                  <item.icon size={19} />
                  <span>{item.label}</span>
                </NavLink>
              ))}
            </nav>
            <div className="sidebar-footer">
              <Avatar src={user?.avatarUrl} name={user?.displayName ?? 'Foydalanuvchi'} size="sm" />
              <span className="user-meta">
                <span className="small strong" style={{ display: 'block' }}>{user?.displayName}</span>
                <span className="tiny muted">@{user?.username}</span>
              </span>
              {themeButton}
            </div>
            <button type="button" className="btn btn-danger btn-block" onClick={doLogout}>
              <LogOut size={16} /> Chiqish
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
