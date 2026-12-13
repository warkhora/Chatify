/** Display name typed on the sign-up form, used when the profile doc is first created. */
let pendingDisplayName: string | null = null;

export function setPendingDisplayName(name: string) {
  pendingDisplayName = name;
}

export function takePendingDisplayName() {
  const n = pendingDisplayName;
  pendingDisplayName = null;
  return n;
}
