import { useSyncExternalStore } from "react";

export interface Prefs {
  desktopNotifications: boolean;
  flashTaskbar: boolean;
  notifyServers: boolean;
  notifyDms: boolean;
  showMemberList: boolean;
  compactMode: boolean;
  reduceMotion: boolean;
}

const KEY = "chatify.prefs.v2";
const DEFAULTS: Prefs = { desktopNotifications: true, flashTaskbar: true, notifyServers: true, notifyDms: true, showMemberList: true, compactMode: false, reduceMotion: false };

let current: Prefs = (() => {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
  } catch {
    return DEFAULTS;
  }
})();
const listeners = new Set<() => void>();

export function getPrefs() {
  return current;
}

export function setPref<K extends keyof Prefs>(k: K, v: Prefs[K]) {
  current = { ...current, [k]: v };
  localStorage.setItem(KEY, JSON.stringify(current));
  listeners.forEach((l) => l());
}

export function usePrefs() {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => current,
  );
}
