import type { LiveFeature, LiveState, Unsubscribe } from '@50gram/shared';
import { createLiveMesh, type LiveMesh } from './internal/rtc-mesh';
import { initialLiveState } from './internal/reducer';

export { LiveStudioView } from './components/LiveStudioView';
export { LiveRoomCard } from './components/LiveRoomCard';
export { LiveGuestPanel } from './components/LiveGuestPanel';
export type { LiveStudioViewProps } from './components/LiveStudioView';
export type { LiveRoomCardProps } from './components/LiveRoomCard';
export type { LiveGuestPanelProps } from './components/LiveGuestPanel';

export { liveReducer, initialLiveState } from './internal/reducer';
export type { LiveAction } from './internal/reducer';
export { createLiveMesh } from './internal/rtc-mesh';
export type { LiveMesh, LiveMeshContext } from './internal/rtc-mesh';

/** Jonli efirlar va kanallar feature obyekti. */
export function createLiveFeature(): LiveFeature {
  let mesh: LiveMesh | null = null;
  const handlers = new Set<(state: LiveState) => void>();

  const requireMesh = (): LiveMesh => {
    if (!mesh) throw new Error('Efir xizmati hali ishga tushmadi');
    return mesh;
  };

  return {
    init(ctx) {
      mesh?.dispose();
      mesh = createLiveMesh(ctx);
      mesh.onState((state) => {
        for (const handler of [...handlers]) handler(state);
      });
    },
    async createRoom(input) {
      return requireMesh().createRoom(input);
    },
    async joinRoom(roomId, role = 'viewer', roomHint) {
      await requireMesh().joinRoom(roomId, role, roomHint);
    },
    async inviteGuest(peerId) {
      await requireMesh().inviteGuest(peerId);
    },
    async sendChat(text) {
      await requireMesh().sendChat(text);
    },
    leaveRoom() {
      if (mesh) mesh.leaveRoom();
    },
    getState() {
      return mesh?.getState() ?? initialLiveState;
    },
    onState(handler): Unsubscribe {
      handlers.add(handler);
      handler(mesh?.getState() ?? initialLiveState);
      return () => {
        handlers.delete(handler);
      };
    },
  };
}
