import { useSyncExternalStore } from "react";
import { getPrefs, setPref } from "./prefs";

/** Opens a URL in the system browser without asking. Only for links Chatify itself makes. */
export function openExternal(url: string) {
  if (window.chatify) void window.chatify.openExternal(url);
  else window.open(url, "_blank", "noopener,noreferrer");
}

export function linkDomain(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
}

export const isTrusted = (url: string) => {
  const d = linkDomain(url);
  return !!d && getPrefs().trustedDomains.includes(d);
};

export function trustDomain(domain: string, trusted = true) {
  const list = getPrefs().trustedDomains.filter((d) => d !== domain);
  setPref("trustedDomains", trusted ? [...list, domain].slice(-200) : list);
}

/* A single pending "are you sure?" request, shown by <LinkGuard />. */
let pending: string | null = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

/** Opens a link someone posted: asks first unless its domain is trusted. */
export function openLink(url: string) {
  if (!/^(https?:|mailto:)/i.test(url)) return;
  if (url.startsWith("mailto:") || isTrusted(url)) return openExternal(url);
  pending = url;
  emit();
}

export function resolveLink(go: boolean, alwaysTrust = false) {
  const url = pending;
  pending = null;
  emit();
  if (!url || !go) return;
  if (alwaysTrust) trustDomain(linkDomain(url));
  openExternal(url);
}

export const usePendingLink = () =>
  useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    () => pending,
  );
