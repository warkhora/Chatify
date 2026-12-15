import { contextBridge, ipcRenderer } from "electron";

export type LinkPreview = { url: string; title: string; description?: string; image?: string; siteName?: string };

const api = {
  platform: process.platform,
  window: {
    minimize: () => ipcRenderer.send("window:minimize"),
    toggleMaximize: () => ipcRenderer.send("window:toggle-maximize"),
    close: () => ipcRenderer.send("window:close"),
    flash: () => ipcRenderer.send("window:flash"),
    show: () => ipcRenderer.send("window:show"),
    isMaximized: (): Promise<boolean> => ipcRenderer.invoke("window:is-maximized"),
    onMaximizedChange: (cb: (maximized: boolean) => void) => {
      const listener = (_: unknown, v: boolean) => cb(v);
      ipcRenderer.on("window:maximized", listener);
      return () => ipcRenderer.removeListener("window:maximized", listener);
    },
    onFocusChange: (cb: (focused: boolean) => void) => {
      const listener = (_: unknown, v: boolean) => cb(v);
      ipcRenderer.on("window:focus", listener);
      return () => ipcRenderer.removeListener("window:focus", listener);
    },
  },
  auth: {
    google: (): Promise<{ idToken: string | null; accessToken: string | null }> => ipcRenderer.invoke("auth:google"),
    cancelGoogle: (): Promise<void> => ipcRenderer.invoke("auth:cancel-google"),
  },
  linkPreview: (url: string): Promise<LinkPreview | null> => ipcRenderer.invoke("link:preview", url),
  openExternal: (url: string): Promise<void> => ipcRenderer.invoke("shell:open-external", url),
  appVersion: (): Promise<string> => ipcRenderer.invoke("app:version"),
  power: {
    idleSeconds: (): Promise<number> => ipcRenderer.invoke("power:idle-seconds"),
    onChange: (cb: (state: "suspend" | "resume" | "lock" | "unlock") => void) => {
      const listener = (_: unknown, v: "suspend" | "resume" | "lock" | "unlock") => cb(v);
      ipcRenderer.on("power", listener);
      return () => ipcRenderer.removeListener("power", listener);
    },
  },
  deepLink: {
    takePending: (): Promise<string | null> => ipcRenderer.invoke("deeplink:take"),
    onLink: (cb: (url: string) => void) => {
      const listener = (_: unknown, url: string) => cb(url);
      ipcRenderer.on("deeplink", listener);
      return () => ipcRenderer.removeListener("deeplink", listener);
    },
  },
};

contextBridge.exposeInMainWorld("chatify", api);

export type ChatifyBridge = typeof api;
