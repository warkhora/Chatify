import { onSnapshot, type DocumentData, type DocumentReference, type DocumentSnapshot, type FirestoreError, type Query, type QuerySnapshot, type SnapshotListenOptions } from "firebase/firestore";

/**
 * onSnapshot that restarts itself after an error.
 *
 * Firestore stops a listener for good when it errors. That happens
 * legitimately right after joining or creating a server: the local cache
 * shows the new membership before the server has committed it, so the
 * first listen on that server's channels is denied. A plain listener then
 * stays dead (empty channel list, "#" headers, missing role). Retrying
 * with a short backoff picks things up as soon as the write lands.
 */
export function resilientSnapshot<T extends DocumentData>(
  target: Query<T> | DocumentReference<T>,
  onNext: (snap: QuerySnapshot<T> & DocumentSnapshot<T>) => void,
  onError?: (e: FirestoreError, willRetry: boolean) => void,
  options: SnapshotListenOptions & { retries?: number } = {},
) {
  const { retries = 6, ...listen } = options;
  let unsub: (() => void) | null = null;
  let timer: number | null = null;
  let attempt = 0;
  let stopped = false;

  const start = () => {
    if (stopped) return;
    const next = (snap: unknown) => {
      attempt = 0;
      onNext(snap as QuerySnapshot<T> & DocumentSnapshot<T>);
    };
    const fail = (e: FirestoreError) => {
      unsub = null;
      const retry = attempt < retries && (e.code === "permission-denied" || e.code === "unavailable" || e.code === "internal" || e.code === "resource-exhausted");
      onError?.(e, retry);
      if (!retry || stopped) return;
      const delay = Math.min(15_000, 600 * 2 ** attempt);
      attempt++;
      timer = window.setTimeout(start, delay);
    };
    unsub = "type" in target && target.type === "document"
      ? onSnapshot(target as DocumentReference<T>, listen, next, fail)
      : onSnapshot(target as Query<T>, listen, next, fail);
  };
  start();
  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    unsub?.();
  };
}
