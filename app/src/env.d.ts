/// <reference types="vite/client" />

export type LinkPreviewData = { url: string; title: string; description?: string; image?: string; siteName?: string };

/** Mirrors the API exposed by electron/preload.ts. */
export interface ChatifyBridge {
  platform: string;
  window: {
    minimize(): void;
    toggleMaximize(): void;
    close(): void;
    flash(): void;
    isMaximized(): Promise<boolean>;
    onMaximizedChange(cb: (maximized: boolean) => void): () => void;
    onFocusChange(cb: (focused: boolean) => void): () => void;
  };
  auth: {
    google(): Promise<{ idToken: string | null; accessToken: string | null }>;
    cancelGoogle(): Promise<void>;
  };
  linkPreview(url: string): Promise<LinkPreviewData | null>;
  openExternal(url: string): Promise<void>;
  appVersion(): Promise<string>;
}

declare global {
  interface Window {
    /** Present only inside the Electron app (exposed by the preload script). */
    chatify?: ChatifyBridge;
  }
}
