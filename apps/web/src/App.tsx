import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from '@/components/AppShell';
import { ToastHost } from '@/components/common';
import { CallOverlay } from '@/features/calls';
import { FeatureRuntimeProvider } from '@/providers/FeatureRuntimeProvider';
import { calls } from '@/runtime';
import { AppProvider, useApp } from '@/store/AppContext';
import { AuthPage } from '@/screens/AuthPage';
import { ChannelsView } from '@/screens/ChannelsView';
import { ChatsView } from '@/screens/ChatsView';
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

export default function App() {
  return (
    <BrowserRouter>
      <AppProvider>
        <FeatureRuntimeProvider>
          <Routes>
            <Route path="/auth" element={<AuthPage />} />
            <Route element={<ProtectedLayout />}>
              <Route path="/" element={<ChatsView />} />
              <Route path="/chats" element={<ChatsView />} />
              <Route path="/chats/:id" element={<ChatsView />} />
              <Route path="/feed" element={<FeedView />} />
              <Route path="/reels" element={<ReelsView />} />
              <Route path="/stories" element={<StoriesView />} />
              <Route path="/notifications" element={<NotificationsView />} />
              <Route path="/profile" element={<ProfileView />} />
              <Route path="/u/:id" element={<ProfileView />} />
              <Route path="/live" element={<LiveView />} />
              <Route path="/channels" element={<ChannelsView />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
          <ToastHost />
          <CallOverlay feature={calls} />
        </FeatureRuntimeProvider>
      </AppProvider>
    </BrowserRouter>
  );
}
