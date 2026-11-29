import type { ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from '@/components/AppShell';
import { ErrorBoundary, ToastHost } from '@/components/common';
import { CallOverlay } from '@/features/calls';
import { FeatureRuntimeProvider } from '@/providers/FeatureRuntimeProvider';
import { calls } from '@/runtime';
import { AppProvider, useApp } from '@/store/AppContext';
import { AuthPage } from '@/screens/AuthPage';
import { ChannelsView } from '@/screens/ChannelsView';
import { ChatsView } from '@/screens/ChatsView';
import { ContactsView } from '@/screens/ContactsView';
import { FeedView } from '@/screens/FeedView';
import { LiveView } from '@/screens/LiveView';
import { NotificationsView } from '@/screens/NotificationsView';
import { ProfileView } from '@/screens/ProfileView';
import { ReelsView } from '@/screens/ReelsView';
import { StoriesView } from '@/screens/StoriesView';

function ProtectedLayout() {
  const { tokens } = useApp();
  return tokens ? <AppShell /> : <Navigate to="/auth" replace />;
}

/** Har bir bo'lim o'z xatosida ham qolgan ilovani ishlatishda davom etadi. */
function guarded(label: string, node: ReactNode): ReactNode {
  return <ErrorBoundary label={label}>{node}</ErrorBoundary>;
}

export default function App() {
  return (
    <BrowserRouter>
      <AppProvider>
        <FeatureRuntimeProvider>
          <Routes>
            <Route path="/auth" element={guarded('Kirish', <AuthPage />)} />
            <Route element={<ProtectedLayout />}>
              <Route path="/" element={guarded('Chatlar', <ChatsView />)} />
              <Route path="/chats" element={guarded('Chatlar', <ChatsView />)} />
              <Route path="/chats/:id" element={guarded('Chatlar', <ChatsView />)} />
              <Route path="/contacts" element={guarded('Kontaktlar', <ContactsView />)} />
              <Route path="/feed" element={guarded('Lenta', <FeedView />)} />
              <Route path="/reels" element={guarded('Reels', <ReelsView />)} />
              <Route path="/stories" element={guarded('Hikoyalar', <StoriesView />)} />
              <Route path="/notifications" element={guarded('Bildirishnomalar', <NotificationsView />)} />
              <Route path="/profile" element={guarded('Profil', <ProfileView />)} />
              <Route path="/u/:id" element={guarded('Profil', <ProfileView />)} />
              <Route path="/live" element={guarded('Jonli efir', <LiveView />)} />
              <Route path="/channels" element={guarded('Kanallar', <ChannelsView />)} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
          <ToastHost />
          <ErrorBoundary label="Qo‘ng‘iroq">
            <CallOverlay feature={calls} />
          </ErrorBoundary>
        </FeatureRuntimeProvider>
      </AppProvider>
    </BrowserRouter>
  );
}
