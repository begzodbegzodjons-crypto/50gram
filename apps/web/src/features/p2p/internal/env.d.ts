export {};

declare global {
  interface ImportMetaEnv {
    readonly VITE_STUN_URL?: string;
  }
}
