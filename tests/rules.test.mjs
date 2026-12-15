// Firestore security rules tests for Chatify v2.1.
// Run from /tests:  npm test   (starts the Firestore emulator automatically)
import { readFileSync } from "node:fs";
import { test, before, after, beforeEach, describe } from "node:test";
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} from "@firebase/rules-unit-testing";
import {
  doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, writeBatch, collection, query, where,
  serverTimestamp, Timestamp, arrayUnion, deleteField,
} from "firebase/firestore";

const OWNER_EMAIL = "joseffretland@gmail.com";
let env;

const ts = () => serverTimestamp();
const profile = (username, extra = {}) => ({
  username,
  displayName: username,
  nameStyle: { font: "inter", colors: ["#ffffff"], angle: 90 },
  bio: "",
  statusText: "",
  avatarThumb: null,
  avatarPreset: "aurora",
  avatarVersion: 0,
  banner: { type: "gradient", colors: ["#7c5cff", "#22d3ee"], angle: 135, version: 0 },
  equippedTag: null,
  badges: [],
  status: "active",
  dmPolicy: "everyone",
  createdAt: ts(),
  updatedAt: ts(),
  ...extra,
});

const ctx = (uid, claims = {}) => env.authenticatedContext(uid, { email: `${uid}@example.com`, email_verified: true, ...claims }).firestore();
const ownerDb = () => env.authenticatedContext("owner", { email: OWNER_EMAIL, email_verified: true }).firestore();

async function onboard(db, uid, username) {
  const b = writeBatch(db);
  b.set(doc(db, "users", uid), profile(username));
  b.set(doc(db, "usernames", username), { uid, createdAt: ts() });
  return b.commit();
}

async function seedUsers(...pairs) {
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    for (const [uid, name] of pairs) {
      await setDoc(doc(db, "users", uid), { ...profile(name), createdAt: Timestamp.now(), updatedAt: Timestamp.now() });
      await setDoc(doc(db, "usernames", name), { uid, createdAt: Timestamp.now() });
    }
  });
}

function message(uid, text = "hi") {
  return { authorId: uid, text, createdAt: ts(), editedAt: null, replyTo: null, reactions: {}, attachments: [] };
}

const ALL_PERMS = ["manageServer", "manageChannels", "manageRoles", "manageInvites", "kickMembers", "banMembers", "deleteMessages", "editMessages", "deleteImages", "manageEmojis"];
const joinDoc = (inviteCode, extra = {}) => ({ role: "member", roleId: "member", rank: 1, perms: [], tags: [], joinedAt: ts(), inviteCode, ...extra });

async function joinServer(uid, sid, code) {
  const db = ctx(uid);
  const b = writeBatch(db);
  b.set(doc(db, "servers", sid, "members", uid), joinDoc(code));
  b.set(doc(db, "users", uid, "servers", sid), { joinedAt: ts() });
  return b.commit();
}

async function makeInvite(db, uid, sid, code = "Abc123XY") {
  const b = writeBatch(db);
  b.set(doc(db, "invites", code), { serverId: sid, createdBy: uid, createdAt: ts(), expiresAt: null });
  b.set(doc(db, "servers", sid, "invites", code), { code, createdBy: uid, createdAt: ts(), expiresAt: null });
  return b.commit();
}

async function befriend(a, b) {
  const id = [a, b].sort().join("_");
  const members = [a, b].sort();
  await setDoc(doc(ctx(a), "friendships", id), { members, requester: a, status: "pending", createdAt: ts(), updatedAt: ts() });
  await updateDoc(doc(ctx(b), "friendships", id), { status: "accepted", updatedAt: ts() });
  return id;
}

async function createServer(db, uid, sid, { rateLimit = 96 } = {}) {
  const b = writeBatch(db);
  b.set(doc(db, "servers", sid), {
    name: "Test Server", description: "", icon: null,
    banner: { type: "gradient", colors: ["#7c5cff"], angle: 90, version: 0 },
    ownerId: uid, rateLimit, nameTag: null, suspended: false, createdAt: ts(), updatedAt: ts(),
  });
  b.set(doc(db, "servers", sid, "members", uid), { role: "owner", roleId: "owner", rank: 100, perms: ALL_PERMS, tags: [], joinedAt: ts(), inviteCode: null });
  b.set(doc(db, "servers", sid, "roles", "member"), { name: "Member", color: "#9aa0b4", rank: 1, perms: [], icon: null, createdAt: ts() });
  b.set(doc(db, "users", uid, "servers", sid), { joinedAt: ts() });
  b.set(doc(db, "servers", sid, "channels", "general"), { name: "general", description: "", position: 0, type: "text", postRoles: [], readPublic: true, history: "full", createdAt: ts(), lastMessageAt: ts() });
  return b.commit();
}

// Sends one channel message paired with its rate-limit tick, as the app does.
async function sendChannelMessage(db, uid, sid, cid, mid, rate) {
  const b = writeBatch(db);
  b.set(doc(db, "servers", sid, "channels", cid, "messages", mid), message(uid));
  const fresh = !rate.exists || Date.now() - rate.windowStart >= 61_000;
  if (fresh) {
    b.set(doc(db, "servers", sid, "rate", uid), { windowStart: ts(), count: 1, last: ts(), lastMessage: `${cid}/${mid}` });
  } else {
    b.set(doc(db, "servers", sid, "rate", uid), { windowStart: rate.windowStartTs, count: rate.count + 1, last: ts(), lastMessage: `${cid}/${mid}` });
  }
  await b.commit();
}

before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-chatify",
    firestore: { rules: readFileSync(new URL("../firestore.rules", import.meta.url), "utf8") },
  });
});
after(async () => env?.cleanup());
beforeEach(async () => env.clearFirestore());

describe("usernames & profiles", () => {
  test("onboarding claims a unique username", async () => {
    await assertSucceeds(onboard(ctx("alice"), "alice", "alice"));
    await assertFails(onboard(ctx("bob"), "bob", "alice"));
    await assertSucceeds(onboard(ctx("bob"), "bob", "bob.smith"));
  });

  test("reserved, offensive and malformed usernames are rejected", async () => {
    for (const bad of ["admin", "chatify_fan", "the.support", "xfuckx", "ab", "Upper", "_lead", "trail.", "way_too_long_username_123"]) {
      await assertFails(onboard(ctx("carol"), "carol", bad));
    }
  });

  test("profiles cannot carry an email or unknown fields", async () => {
    const db = ctx("dave");
    const b = writeBatch(db);
    b.set(doc(db, "users", "dave"), { ...profile("dave"), email: "dave@example.com" });
    b.set(doc(db, "usernames", "dave"), { uid: "dave", createdAt: ts() });
    await assertFails(b.commit());
  });

  test("users cannot grant themselves badges", async () => {
    await seedUsers(["erin", "erin"]);
    await assertFails(updateDoc(doc(ctx("erin"), "users", "erin"), { badges: ["staff"], updatedAt: ts() }));
    await assertSucceeds(updateDoc(doc(ctx("erin"), "users", "erin"), { bio: "hello", updatedAt: ts() }));
  });

  test("username lookups are get-only", async () => {
    await seedUsers(["alice", "alice"]);
    await assertSucceeds(getDoc(doc(ctx("bob"), "usernames", "alice")));
    await assertFails(getDocs(collection(ctx("bob"), "usernames")));
  });
});

describe("private account data", () => {
  test("email is readable only by its owner and admins", async () => {
    await seedUsers(["alice", "alice"]);
    await assertSucceeds(setDoc(doc(ctx("alice"), "usersPrivate", "alice"), { email: "alice@example.com", deletionScheduledAt: null, createdAt: ts() }));
    await assertSucceeds(getDoc(doc(ctx("alice"), "usersPrivate", "alice")));
    await assertFails(getDoc(doc(ctx("bob"), "usersPrivate", "alice")));
    await assertSucceeds(getDoc(doc(ownerDb(), "usersPrivate", "alice")));
  });

  test("cannot store someone else's email", async () => {
    await assertFails(setDoc(doc(ctx("alice"), "usersPrivate", "alice"), { email: "spoof@example.com", deletionScheduledAt: null, createdAt: ts() }));
  });

  test("deletion is scheduled exactly 14 days out", async () => {
    await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), "usersPrivate", "alice"), { email: "alice@example.com", deletionScheduledAt: null, createdAt: Timestamp.now() }));
    const db = ctx("alice");
    const in1 = Timestamp.fromMillis(Date.now() + 86_400_000);
    const in14 = Timestamp.fromMillis(Date.now() + 14 * 86_400_000);
    await assertFails(updateDoc(doc(db, "usersPrivate", "alice"), { deletionScheduledAt: in1 }));
    await assertSucceeds(updateDoc(doc(db, "usersPrivate", "alice"), { deletionScheduledAt: in14 }));
    await assertSucceeds(updateDoc(doc(db, "usersPrivate", "alice"), { deletionScheduledAt: null }));
  });
});

describe("protected owner & admins", () => {
  test("verified owner syncs a permanent Super Admin record", async () => {
    const db = ownerDb();
    const rec = { role: "super", email: OWNER_EMAIL, protected: true, addedBy: "owner", addedAt: ts() };
    await assertSucceeds(setDoc(doc(db, "admins", "owner"), rec));
    await assertFails(updateDoc(doc(db, "admins", "owner"), { role: "admin" }));
    await assertFails(deleteDoc(doc(db, "admins", "owner")));
  });

  test("an unverified owner email is not an admin", async () => {
    const db = env.authenticatedContext("owner", { email: OWNER_EMAIL, email_verified: false }).firestore();
    await assertFails(setDoc(doc(db, "admins", "owner"), { role: "super", email: OWNER_EMAIL, protected: true, addedBy: "owner", addedAt: ts() }));
    await env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), "usersPrivate", "alice"), { email: "a@example.com", deletionScheduledAt: null, createdAt: Timestamp.now() }));
    await assertFails(getDoc(doc(db, "usersPrivate", "alice")));
  });

  test("owner promotes and demotes admins; nobody can demote the owner", async () => {
    await assertSucceeds(setDoc(doc(ownerDb(), "admins", "owner"), { role: "super", email: OWNER_EMAIL, protected: true, addedBy: "owner", addedAt: ts() }));
    await assertSucceeds(setDoc(doc(ownerDb(), "admins", "bob"), { role: "admin", email: null, protected: false, addedBy: "owner", addedAt: ts() }));
    // Admin bob cannot promote others, edit, or remove the owner.
    await assertFails(setDoc(doc(ctx("bob"), "admins", "carol"), { role: "admin", email: null, protected: false, addedBy: "bob", addedAt: ts() }));
    await assertFails(deleteDoc(doc(ctx("bob"), "admins", "owner")));
    await assertFails(updateDoc(doc(ctx("bob"), "admins", "owner"), { protected: false }));
    // Someone else cannot squat the owner's protected record shape.
    await assertFails(setDoc(doc(ctx("mallory"), "admins", "mallory"), { role: "super", email: OWNER_EMAIL, protected: true, addedBy: "mallory", addedAt: ts() }));
    // Owner demotes bob.
    await assertSucceeds(deleteDoc(doc(ownerDb(), "admins", "bob")));
  });

  test("admins moderate profiles but can never ban the protected owner", async () => {
    await seedUsers(["owner", "josef"], ["bob", "bob"], ["carol", "carol"]);
    await assertSucceeds(setDoc(doc(ownerDb(), "admins", "owner"), { role: "super", email: OWNER_EMAIL, protected: true, addedBy: "owner", addedAt: ts() }));
    await assertSucceeds(setDoc(doc(ownerDb(), "admins", "bob"), { role: "admin", email: null, protected: false, addedBy: "owner", addedAt: ts() }));
    await assertSucceeds(updateDoc(doc(ctx("bob"), "users", "carol"), { status: "banned", updatedAt: ts() }));
    await assertFails(updateDoc(doc(ctx("bob"), "users", "owner"), { status: "banned", updatedAt: ts() }));
    await assertFails(updateDoc(doc(ctx("bob"), "users", "owner"), { displayName: "pwned", updatedAt: ts() }));
    // A banned user can't unban themselves.
    await assertFails(updateDoc(doc(ctx("carol"), "users", "carol"), { status: "active", updatedAt: ts() }));
  });
});

describe("private conversations (members only, no admin access)", () => {
  test("DMs are readable only by their two members — never by admins", async () => {
    await seedUsers(["alice", "alice"], ["bob", "bob"], ["owner", "josef"]);
    await assertSucceeds(setDoc(doc(ownerDb(), "admins", "owner"), { role: "super", email: OWNER_EMAIL, protected: true, addedBy: "owner", addedAt: ts() }));
    const dmId = "alice_bob";
    const a = ctx("alice");
    await assertFails(setDoc(doc(a, "dms", dmId), { members: ["alice", "bob"], createdAt: ts(), lastMessageAt: ts() }));
    await befriend("alice", "bob");
    await assertSucceeds(setDoc(doc(a, "dms", dmId), { members: ["alice", "bob"], createdAt: ts(), lastMessageAt: ts() }));
    await assertSucceeds(setDoc(doc(a, "dms", dmId, "messages", "m1"), message("alice")));
    await assertSucceeds(getDoc(doc(ctx("bob"), "dms", dmId, "messages", "m1")));
    await assertFails(getDoc(doc(ctx("carol"), "dms", dmId, "messages", "m1")));
    await assertFails(getDoc(doc(ownerDb(), "dms", dmId)));
    await assertFails(getDoc(doc(ownerDb(), "dms", dmId, "messages", "m1")));
    await assertFails(getDocs(collection(ownerDb(), "dms", dmId, "messages")));
  });

  test("group chats allow 2–10 members and keep admins out", async () => {
    await seedUsers(["alice", "alice"], ["owner", "josef"]);
    await assertSucceeds(setDoc(doc(ownerDb(), "admins", "owner"), { role: "super", email: OWNER_EMAIL, protected: true, addedBy: "owner", addedAt: ts() }));
    const a = ctx("alice");
    const base = { name: "Crew", icon: null, ownerId: "alice", createdAt: ts(), updatedAt: ts(), lastMessageAt: ts() };
    const eleven = ["alice", ...Array.from({ length: 10 }, (_, i) => `u${i}`)];
    await assertFails(setDoc(doc(a, "groupChats", "g0"), { ...base, members: ["alice"] }));
    await assertFails(setDoc(doc(a, "groupChats", "g0"), { ...base, members: eleven }));
    await assertFails(setDoc(doc(a, "groupChats", "g0"), { ...base, members: ["alice", "bob", "bob"] }));
    await assertSucceeds(setDoc(doc(a, "groupChats", "g1"), { ...base, members: ["alice", "bob", "carol"] }));
    await assertSucceeds(setDoc(doc(a, "groupChats", "g1", "messages", "m1"), message("alice")));
    await assertSucceeds(getDoc(doc(ctx("carol"), "groupChats", "g1", "messages", "m1")));
    await assertFails(getDoc(doc(ctx("dave"), "groupChats", "g1", "messages", "m1")));
    await assertFails(getDoc(doc(ownerDb(), "groupChats", "g1")));
    await assertFails(getDoc(doc(ownerDb(), "groupChats", "g1", "messages", "m1")));
    // Adding an 11th member fails; non-owners can leave but not kick.
    await assertFails(updateDoc(doc(a, "groupChats", "g1"), { members: eleven, updatedAt: ts() }));
    await assertFails(updateDoc(doc(ctx("bob"), "groupChats", "g1"), { members: ["alice", "bob"], updatedAt: ts() }));
    await assertSucceeds(updateDoc(doc(ctx("bob"), "groupChats", "g1"), { members: ["alice", "carol"], updatedAt: ts() }));
  });
});

describe("servers & anti-spam", () => {
  test("create a server, invite a member, and keep outsiders out", async () => {
    await seedUsers(["alice", "alice"], ["bob", "bob"], ["carol", "carol"]);
    const a = ctx("alice");
    await assertSucceeds(createServer(a, "alice", "s1"));
    // Invite
    const b = writeBatch(a);
    b.set(doc(a, "invites", "Abc123XY"), { serverId: "s1", createdBy: "alice", createdAt: ts(), expiresAt: null });
    b.set(doc(a, "servers", "s1", "invites", "Abc123XY"), { code: "Abc123XY", createdBy: "alice", createdAt: ts(), expiresAt: null });
    await assertSucceeds(b.commit());
    // Bob joins with the invite; carol tries without one.
    const bob = ctx("bob");
    const jb = writeBatch(bob);
    jb.set(doc(bob, "servers", "s1", "members", "bob"), joinDoc("Abc123XY"));
    jb.set(doc(bob, "users", "bob", "servers", "s1"), { joinedAt: ts() });
    await assertSucceeds(jb.commit());
    await assertFails(setDoc(doc(ctx("carol"), "servers", "s1", "members", "carol"), joinDoc("nope1234")));
    await assertFails(setDoc(doc(ctx("carol"), "servers", "s1", "members", "carol"), joinDoc("Abc123XY", { rank: 50 })));
    await assertFails(setDoc(doc(ctx("carol"), "servers", "s1", "members", "carol"), joinDoc("Abc123XY", { perms: ["banMembers"] })));
    // Outsiders can't read channels; members can't promote themselves.
    await assertFails(getDocs(collection(ctx("carol"), "servers", "s1", "channels")));
    await assertSucceeds(getDocs(collection(bob, "servers", "s1", "channels")));
    await assertFails(updateDoc(doc(bob, "servers", "s1", "members", "bob"), { role: "admin" }));
    await assertFails(updateDoc(doc(bob, "servers", "s1", "members", "bob"), { rank: 99, perms: ALL_PERMS }));
    // Rate-limit setting must stay in 10–256.
    await assertFails(updateDoc(doc(a, "servers", "s1"), { rateLimit: 5, updatedAt: ts() }));
    await assertFails(updateDoc(doc(a, "servers", "s1"), { rateLimit: 300, updatedAt: ts() }));
    await assertSucceeds(updateDoc(doc(a, "servers", "s1"), { rateLimit: 10, updatedAt: ts() }));
    // Banned users can't rejoin.
    await assertSucceeds(setDoc(doc(a, "servers", "s1", "bans", "carol"), { by: "alice", at: ts() }));
    await assertFails(setDoc(doc(ctx("carol"), "servers", "s1", "members", "carol"), joinDoc("Abc123XY")));
  });

  test("messages need a rate tick, and the server limit is enforced in the database", async () => {
    await seedUsers(["alice", "alice"]);
    const a = ctx("alice");
    await assertSucceeds(createServer(a, "alice", "s2", { rateLimit: 10 }));
    // A message without the paired rate tick is rejected.
    await assertFails(setDoc(doc(a, "servers", "s2", "channels", "general", "messages", "x0"), message("alice")));
    let rate = { exists: false };
    for (let i = 1; i <= 10; i++) {
      await assertSucceeds(sendChannelMessage(a, "alice", "s2", "general", `m${i}`, rate));
      const snap = await getDoc(doc(a, "servers", "s2", "rate", "alice"));
      const d = snap.data();
      rate = { exists: true, count: d.count, windowStart: d.windowStart.toMillis(), windowStartTs: d.windowStart };
    }
    // 11th message in the same minute: blocked by the rules.
    await assertFails(sendChannelMessage(a, "alice", "s2", "general", "m11", rate));
    // Resetting the window early is also blocked.
    const b = writeBatch(a);
    b.set(doc(a, "servers", "s2", "channels", "general", "messages", "m12"), message("alice"));
    b.set(doc(a, "servers", "s2", "rate", "alice"), { windowStart: ts(), count: 1, last: ts(), lastMessage: "general/m12" });
    await assertFails(b.commit());
  });
});

describe("custom emojis, support & reports", () => {
  test("users upload personal emojis; server emojis need server admin", async () => {
    await seedUsers(["alice", "alice"], ["bob", "bob"]);
    await assertSucceeds(createServer(ctx("alice"), "alice", "s3"));
    const png = "data:image/png;base64,iVBORw0KGgo=";
    await assertSucceeds(setDoc(doc(ctx("bob"), "customEmojis", "e1"), { name: "party_cat", ownerType: "user", ownerId: "bob", createdBy: "bob", data: png, createdAt: ts() }));
    await assertFails(setDoc(doc(ctx("bob"), "customEmojis", "e2"), { name: "srv", ownerType: "server", ownerId: "s3", createdBy: "bob", data: png, createdAt: ts() }));
    await assertSucceeds(setDoc(doc(ctx("alice"), "customEmojis", "e3"), { name: "srv", ownerType: "server", ownerId: "s3", createdBy: "alice", data: png, createdAt: ts() }));
  });

  test("support tickets are private to the reporter and admins", async () => {
    await assertSucceeds(setDoc(doc(ownerDb(), "admins", "owner"), { role: "super", email: OWNER_EMAIL, protected: true, addedBy: "owner", addedAt: ts() }));
    const a = ctx("alice");
    const b = writeBatch(a);
    b.set(doc(a, "supportTickets", "t1"), { uid: "alice", type: "report", subject: "Spam", status: "open", reportId: "r1", createdAt: ts(), updatedAt: ts(), lastMessageAt: ts(), lastFromAdmin: false });
    b.set(doc(a, "supportTickets", "t1", "messages", "m1"), { authorId: "alice", text: "Help", fromAdmin: false, createdAt: ts() });
    b.set(doc(a, "reports", "r1"), { reporterId: "alice", targetType: "user", targetId: "bob", targetLabel: "@bob", reason: "Spam", details: "", excerpt: "", ticketId: "t1", status: "open", createdAt: ts() });
    await assertSucceeds(b.commit());
    await assertFails(getDoc(doc(ctx("bob"), "supportTickets", "t1")));
    await assertFails(getDocs(collection(ctx("bob"), "supportTickets", "t1", "messages")));
    await assertSucceeds(getDocs(query(collection(a, "supportTickets"), where("uid", "==", "alice"))));
    // Admin reads, replies and updates status.
    const o = ownerDb();
    await assertSucceeds(getDocs(collection(o, "supportTickets")));
    await assertSucceeds(setDoc(doc(o, "supportTickets", "t1", "messages", "m2"), { authorId: "owner", text: "On it", fromAdmin: true, createdAt: ts() }));
    await assertSucceeds(updateDoc(doc(o, "supportTickets", "t1"), { status: "in-progress", updatedAt: ts(), lastFromAdmin: true, lastMessageAt: ts() }));
    // Users can't pose as admins.
    await assertFails(setDoc(doc(a, "supportTickets", "t1", "messages", "m3"), { authorId: "alice", text: "x", fromAdmin: true, createdAt: ts() }));
  });
});

describe("reactions", () => {
  test("users can only change their own reaction entry", async () => {
    await seedUsers(["alice", "alice"], ["bob", "bob"]);
    const a = ctx("alice");
    await befriend("alice", "bob");
    await setDoc(doc(a, "dms", "alice_bob"), { members: ["alice", "bob"], createdAt: ts(), lastMessageAt: ts() });
    await setDoc(doc(a, "dms", "alice_bob", "messages", "m1"), message("alice"));
    await assertSucceeds(updateDoc(doc(ctx("bob"), "dms", "alice_bob", "messages", "m1"), { "reactions.bob": arrayUnion("🔥") }));
    await assertFails(updateDoc(doc(ctx("bob"), "dms", "alice_bob", "messages", "m1"), { "reactions.alice": arrayUnion("🔥") }));
    await assertSucceeds(updateDoc(doc(ctx("bob"), "dms", "alice_bob", "messages", "m1"), { "reactions.bob": deleteField() }));
  });
});

describe("expression budget with maximum-size data", () => {
  const four = ["#ff0000", "#00ff00", "#0000ff", "#ffffff"];
  test("full profile edit, server tag, and equipping that tag all fit", async () => {
    await seedUsers(["alice", "alice"], ["bob", "bob"]);
    const a = ctx("alice");
    await assertSucceeds(updateDoc(doc(a, "users", "alice"), {
      displayName: "Alice ✨", bio: "x".repeat(190), statusText: "y".repeat(60),
      nameStyle: { font: "playfair", colors: four, angle: 270 },
      banner: { type: "gradient", colors: four, angle: 45, version: 3 },
      updatedAt: ts(),
    }));
    await assertSucceeds(createServer(a, "alice", "s9"));
    await assertSucceeds(updateDoc(doc(a, "servers", "s9"), {
      name: "Maximum", description: "d".repeat(300), rateLimit: 256,
      banner: { type: "gradient", colors: four, angle: 360, version: 1 },
      nameTag: { text: "MAXED", colors: four, icon: "⚡" }, updatedAt: ts(),
    }));
    await assertSucceeds(updateDoc(doc(a, "users", "alice"), {
      equippedTag: { serverId: "s9", text: "MAXED", colors: four, icon: "⚡" }, updatedAt: ts(),
    }));
    // A forged tag from a server you're not in is rejected.
    await assertFails(updateDoc(doc(ctx("bob"), "users", "bob"), {
      equippedTag: { serverId: "s9", text: "MAXED", colors: four, icon: "⚡" }, updatedAt: ts(),
    }));
    // Admin moderation of a maximum-size profile.
    await assertSucceeds(setDoc(doc(ownerDb(), "admins", "owner"), { role: "super", email: OWNER_EMAIL, protected: true, addedBy: "owner", addedAt: ts() }));
    await assertSucceeds(updateDoc(doc(ownerDb(), "users", "alice"), { bio: "", badges: ["verified"], updatedAt: ts() }));
  });
});

describe("v2 app flows", () => {
  test("a user can reply to an in-progress ticket and reopen a resolved one", async () => {
    await assertSucceeds(setDoc(doc(ownerDb(), "admins", "owner"), { role: "super", email: OWNER_EMAIL, protected: true, addedBy: "owner", addedAt: ts() }));
    const a = ctx("alice");
    const b = writeBatch(a);
    b.set(doc(a, "supportTickets", "t1"), { uid: "alice", type: "question", subject: "Hi", status: "open", reportId: null, createdAt: ts(), updatedAt: ts(), lastMessageAt: ts(), lastFromAdmin: false });
    b.set(doc(a, "supportTickets", "t1", "messages", "m1"), { authorId: "alice", text: "Help", fromAdmin: false, createdAt: ts() });
    await assertSucceeds(b.commit());
    await assertSucceeds(updateDoc(doc(ownerDb(), "supportTickets", "t1"), { status: "in-progress", updatedAt: ts(), lastFromAdmin: true, lastMessageAt: ts() }));
    // User reply keeps "in-progress".
    const r = writeBatch(a);
    r.set(doc(a, "supportTickets", "t1", "messages", "m2"), { authorId: "alice", text: "More info", fromAdmin: false, createdAt: ts() });
    r.update(doc(a, "supportTickets", "t1"), { status: "in-progress", updatedAt: ts(), lastMessageAt: ts(), lastFromAdmin: false });
    await assertSucceeds(r.commit());
    // Users can't mark their own ticket in-progress, but can resolve and reopen it.
    await assertSucceeds(updateDoc(doc(a, "supportTickets", "t1"), { status: "resolved", updatedAt: ts(), lastFromAdmin: false }));
    await assertFails(updateDoc(doc(a, "supportTickets", "t1"), { status: "in-progress", updatedAt: ts(), lastFromAdmin: false }));
    await assertSucceeds(updateDoc(doc(a, "supportTickets", "t1"), { status: "open", updatedAt: ts(), lastFromAdmin: false }));
  });

  test("kick and ban clean up the member's server index; moderators can't kick", async () => {
    await seedUsers(["alice", "alice"], ["bob", "bob"], ["mod", "mod"]);
    const a = ctx("alice");
    await assertSucceeds(createServer(a, "alice", "s1"));
    await assertSucceeds(setDoc(doc(a, "invites", "Abc123XY"), { serverId: "s1", createdBy: "alice", createdAt: ts(), expiresAt: null }));
    for (const uid of ["bob", "mod"]) {
      const db = ctx(uid);
      const jb = writeBatch(db);
      jb.set(doc(db, "servers", "s1", "members", uid), joinDoc("Abc123XY"));
      jb.set(doc(db, "users", uid, "servers", "s1"), { joinedAt: ts() });
      await assertSucceeds(jb.commit());
    }
    const modPerms = ["deleteMessages", "manageInvites"];
    await assertSucceeds(setDoc(doc(a, "servers", "s1", "roles", "mods"), { name: "Moderator", color: "#22d3ee", rank: 50, perms: modPerms, icon: null, createdAt: ts() }));
    await assertSucceeds(updateDoc(doc(a, "servers", "s1", "members", "mod"), { roleId: "mods", rank: 50, perms: modPerms }));
    const m = ctx("mod");
    const mk = writeBatch(m);
    mk.delete(doc(m, "servers", "s1", "members", "bob"));
    mk.delete(doc(m, "users", "bob", "servers", "s1"));
    await assertFails(mk.commit());
    // Moderators can create invites.
    const inv = writeBatch(m);
    inv.set(doc(m, "invites", "Mod12345"), { serverId: "s1", createdBy: "mod", createdAt: ts(), expiresAt: null });
    inv.set(doc(m, "servers", "s1", "invites", "Mod12345"), { code: "Mod12345", createdBy: "mod", createdAt: ts(), expiresAt: null });
    await assertSucceeds(inv.commit());
    // Owner bans bob in one batch (ban + member + index).
    const ban = writeBatch(a);
    ban.set(doc(a, "servers", "s1", "bans", "bob"), { by: "alice", at: ts() });
    ban.delete(doc(a, "servers", "s1", "members", "bob"));
    ban.delete(doc(a, "users", "bob", "servers", "s1"));
    await assertSucceeds(ban.commit());
    // A user can always forget a server index entry.
    await assertSucceeds(deleteDoc(doc(ctx("mod"), "users", "mod", "servers", "s1")));
  });

  test("leaving a server with its tag equipped, then unequipping", async () => {
    await seedUsers(["alice", "alice"], ["bob", "bob"]);
    const a = ctx("alice");
    await assertSucceeds(createServer(a, "alice", "s1"));
    const tag = { text: "CREW", colors: ["#7c5cff", "#22d3ee"], icon: "⭐" };
    await assertSucceeds(updateDoc(doc(a, "servers", "s1"), { nameTag: tag, updatedAt: ts() }));
    await assertSucceeds(setDoc(doc(a, "invites", "Abc123XY"), { serverId: "s1", createdBy: "alice", createdAt: ts(), expiresAt: null }));
    const bob = ctx("bob");
    const jb = writeBatch(bob);
    jb.set(doc(bob, "servers", "s1", "members", "bob"), joinDoc("Abc123XY"));
    jb.set(doc(bob, "users", "bob", "servers", "s1"), { joinedAt: ts() });
    await assertSucceeds(jb.commit());
    await assertSucceeds(updateDoc(doc(bob, "users", "bob"), { equippedTag: { ...tag, serverId: "s1" }, updatedAt: ts() }));
    // A forged tag is rejected.
    await assertFails(updateDoc(doc(bob, "users", "bob"), { equippedTag: { ...tag, text: "FAKE", serverId: "s1" }, updatedAt: ts() }));
    const lv = writeBatch(bob);
    lv.delete(doc(bob, "servers", "s1", "members", "bob"));
    lv.delete(doc(bob, "users", "bob", "servers", "s1"));
    await assertSucceeds(lv.commit());
    // Other profile edits still work while the stale tag is equipped, and unequipping works.
    await assertSucceeds(updateDoc(doc(bob, "users", "bob"), { bio: "still here", updatedAt: ts() }));
    await assertSucceeds(updateDoc(doc(bob, "users", "bob"), { equippedTag: null, updatedAt: ts() }));
  });

  test("group owner can leave by handing over ownership; members can't seize it", async () => {
    await seedUsers(["alice", "alice"], ["bob", "bob"], ["carol", "carol"]);
    const a = ctx("alice");
    const base = { name: "Crew", icon: null, ownerId: "alice", createdAt: ts(), updatedAt: ts(), lastMessageAt: ts() };
    await assertSucceeds(setDoc(doc(a, "groupChats", "g1"), { ...base, members: ["alice", "bob", "carol"] }));
    await assertFails(updateDoc(doc(ctx("bob"), "groupChats", "g1"), { ownerId: "bob", updatedAt: ts() }));
    await assertSucceeds(updateDoc(doc(a, "groupChats", "g1"), { name: "Crew 2", updatedAt: ts() }));
    await assertSucceeds(updateDoc(doc(a, "groupChats", "g1"), { members: ["bob", "carol"], ownerId: "bob", updatedAt: ts() }));
    await assertFails(getDoc(doc(a, "groupChats", "g1")));
    await assertSucceeds(deleteDoc(doc(ctx("bob"), "groupChats", "g1")));
  });

  test("admins reset a user's avatar to a preset", async () => {
    await seedUsers(["alice", "alice"]);
    await assertSucceeds(setDoc(doc(ownerDb(), "admins", "owner"), { role: "super", email: OWNER_EMAIL, protected: true, addedBy: "owner", addedAt: ts() }));
    await assertSucceeds(updateDoc(doc(ownerDb(), "users", "alice"), { avatarThumb: null, avatarPreset: "aurora", updatedAt: ts() }));
  });
});

describe("v2.1: friends, held messages & blocking", () => {
  test("friend requests: only the recipient accepts; DMs hold messages until then", async () => {
    await seedUsers(["alice", "alice"], ["bob", "bob"], ["carol", "carol"]);
    const id = "alice_bob";
    const req = { members: ["alice", "bob"], requester: "alice", status: "pending", createdAt: ts(), updatedAt: ts() };
    // Can't send a request on someone else's behalf or pre-accepted.
    await assertFails(setDoc(doc(ctx("carol"), "friendships", id), { ...req, requester: "carol" }));
    await assertFails(setDoc(doc(ctx("alice"), "friendships", id), { ...req, status: "accepted" }));
    await assertSucceeds(setDoc(doc(ctx("alice"), "friendships", id), req));
    // The requester can open the DM and queue held messages only.
    const a = ctx("alice");
    await assertSucceeds(setDoc(doc(a, "dms", id), { members: ["alice", "bob"], createdAt: ts(), lastMessageAt: ts() }));
    await assertFails(setDoc(doc(a, "dms", id, "messages", "m0"), message("alice")));
    await assertSucceeds(setDoc(doc(a, "dms", id, "messages", "m1"), { ...message("alice", "hey"), held: true }));
    await assertSucceeds(getDocs(query(collection(a, "dms", id, "messages"), where("authorId", "==", "alice"))));
    // The recipient can't read held messages or reply yet.
    const b = ctx("bob");
    await assertFails(getDoc(doc(b, "dms", id, "messages", "m1")));
    await assertFails(setDoc(doc(b, "dms", id, "messages", "b1"), { ...message("bob"), held: true }));
    // The requester can't accept their own request.
    await assertFails(updateDoc(doc(a, "friendships", id), { status: "accepted", updatedAt: ts() }));
    await assertSucceeds(updateDoc(doc(b, "friendships", id), { status: "accepted", updatedAt: ts() }));
    // Accepted: held messages become readable; new ones must not be held.
    await assertSucceeds(getDoc(doc(b, "dms", id, "messages", "m1")));
    await assertSucceeds(getDocs(collection(b, "dms", id, "messages")));
    await assertSucceeds(setDoc(doc(b, "dms", id, "messages", "b2"), message("bob", "hi!")));
    await assertFails(setDoc(doc(a, "dms", id, "messages", "m2"), { ...message("alice"), held: true }));
  });

  test("blocking stops requests, DMs and messages in both directions", async () => {
    await seedUsers(["alice", "alice"], ["bob", "bob"]);
    const id = await befriend("alice", "bob");
    await assertSucceeds(setDoc(doc(ctx("alice"), "dms", id), { members: ["alice", "bob"], createdAt: ts(), lastMessageAt: ts() }));
    await assertSucceeds(setDoc(doc(ctx("bob"), "users", "bob", "blocked", "alice"), { at: ts() }));
    await assertFails(setDoc(doc(ctx("alice"), "dms", id, "messages", "m1"), message("alice")));
    await assertFails(setDoc(doc(ctx("bob"), "dms", id, "messages", "m2"), message("bob")));
    await assertSucceeds(deleteDoc(doc(ctx("bob"), "friendships", id)));
    await assertFails(setDoc(doc(ctx("alice"), "friendships", id), { members: ["alice", "bob"], requester: "alice", status: "pending", createdAt: ts(), updatedAt: ts() }));
    // Users who turned off friend requests can't receive them.
    await assertSucceeds(deleteDoc(doc(ctx("bob"), "users", "bob", "blocked", "alice")));
    await assertSucceeds(updateDoc(doc(ctx("bob"), "users", "bob"), { dmPolicy: "nobody", updatedAt: ts() }));
    await assertFails(setDoc(doc(ctx("alice"), "friendships", id), { members: ["alice", "bob"], requester: "alice", status: "pending", createdAt: ts(), updatedAt: ts() }));
  });
});

describe("v2.1: roles, ranks & channel types", () => {
  async function setup() {
    await seedUsers(["alice", "alice"], ["bob", "bob"], ["carol", "carol"], ["dave", "dave"]);
    const a = ctx("alice");
    await assertSucceeds(createServer(a, "alice", "s1"));
    await assertSucceeds(makeInvite(a, "alice", "s1"));
    for (const u of ["bob", "carol", "dave"]) await assertSucceeds(joinServer(u, "s1", "Abc123XY"));
    // bob = admin (rank 80, manages roles), carol = helper (rank 20)
    const adminPerms = ["manageRoles", "kickMembers", "deleteMessages", "manageChannels"];
    await assertSucceeds(setDoc(doc(a, "servers", "s1", "roles", "admin"), { name: "Admin", color: "#ff6b81", rank: 80, perms: adminPerms, icon: null, createdAt: ts() }));
    await assertSucceeds(setDoc(doc(a, "servers", "s1", "roles", "helper"), { name: "Helper", color: "#3ee08f", rank: 20, perms: ["deleteMessages"], icon: null, createdAt: ts() }));
    await assertSucceeds(updateDoc(doc(a, "servers", "s1", "members", "bob"), { roleId: "admin", rank: 80, perms: adminPerms }));
    await assertSucceeds(updateDoc(doc(a, "servers", "s1", "members", "carol"), { roleId: "helper", rank: 20, perms: ["deleteMessages"] }));
    return a;
  }

  test("roles can only be edited or assigned below your own rank", async () => {
    await setup();
    const b = ctx("bob");
    // bob (80) can create a role below 80 but not at/above, nor grant perms he lacks.
    await assertSucceeds(setDoc(doc(b, "servers", "s1", "roles", "vip"), { name: "VIP", color: "#f5b942", rank: 30, perms: ["deleteMessages"], icon: "⭐", createdAt: ts() }));
    await assertFails(setDoc(doc(b, "servers", "s1", "roles", "boss"), { name: "Boss", color: "#f5b942", rank: 80, perms: [], icon: null, createdAt: ts() }));
    await assertFails(setDoc(doc(b, "servers", "s1", "roles", "banner"), { name: "Banner", color: "#f5b942", rank: 10, perms: ["banMembers"], icon: null, createdAt: ts() }));
    await assertFails(setDoc(doc(b, "servers", "s1", "roles", "owner"), { name: "Owner", color: "#f5b942", rank: 10, perms: [], icon: null, createdAt: ts() }));
    // bob can't edit his own role (rank 80 is not below 80).
    await assertFails(updateDoc(doc(b, "servers", "s1", "roles", "admin"), { name: "Admin+" }));
    await assertSucceeds(updateDoc(doc(b, "servers", "s1", "roles", "helper"), { name: "Helpers" }));
    // Built-in member/explorer ranks are fixed.
    await assertFails(updateDoc(doc(b, "servers", "s1", "roles", "member"), { rank: 5 }));
    // bob assigns helper/vip to dave (rank 1) — fine; can't touch the owner or himself.
    await assertSucceeds(updateDoc(doc(b, "servers", "s1", "members", "dave"), { roleId: "vip", rank: 30, perms: ["deleteMessages"] }));
    await assertFails(updateDoc(doc(b, "servers", "s1", "members", "dave"), { roleId: "vip", rank: 79, perms: ["deleteMessages"] }));
    await assertFails(updateDoc(doc(b, "servers", "s1", "members", "alice"), { roleId: "member", rank: 1, perms: [] }));
    await assertFails(updateDoc(doc(b, "servers", "s1", "members", "bob"), { roleId: "member", rank: 1, perms: [] }));
    // carol (20) can't manage roles at all.
    await assertFails(updateDoc(doc(ctx("carol"), "servers", "s1", "members", "dave"), { roleId: "member", rank: 1, perms: [] }));
    // Kicking needs kickMembers and a lower rank; the owner can never be removed.
    await assertFails(deleteDoc(doc(ctx("carol"), "servers", "s1", "members", "dave")));
    await assertFails(deleteDoc(doc(b, "servers", "s1", "members", "alice")));
    await assertSucceeds(deleteDoc(doc(b, "servers", "s1", "members", "carol")));
    await assertFails(deleteDoc(doc(ctx("alice"), "servers", "s1", "members", "alice")));
  });

  test("post roles restrict who can post, and posts need a title", async () => {
    const a = await setup();
    // An announcement channel only helpers (and channel managers) can post in.
    await assertSucceeds(setDoc(doc(ctx("bob"), "servers", "s1", "channels", "news"), { name: "news", description: "", position: 1, type: "announcement", postRoles: ["helper"], readPublic: true, history: "full", createdAt: ts(), lastMessageAt: ts() }));
    await assertFails(setDoc(doc(ctx("carol"), "servers", "s1", "channels", "nope"), { name: "nope", description: "", position: 2, createdAt: ts(), lastMessageAt: ts() }));
    const post = (uid, mid, extra = {}) => {
      const db = ctx(uid);
      const b = writeBatch(db);
      b.set(doc(db, "servers", "s1", "channels", "news", "messages", mid), { ...message(uid, "body"), kind: "post", title: "Big news", replyCount: 0, ...extra });
      b.set(doc(db, "servers", "s1", "rate", uid), { windowStart: ts(), count: 1, last: ts(), lastMessage: `news/${mid}` });
      return b.commit();
    };
    await assertFails(post("dave", "d1"));
    await assertFails(post("carol", "c0", { title: "" }));
    await assertFails(post("carol", "c0", { kind: "msg" }));
    await assertSucceeds(post("carol", "c1"));
    // Readers who can't post can still read (readPublic), until it's turned off.
    await assertSucceeds(getDocs(collection(ctx("dave"), "servers", "s1", "channels", "news", "messages")));
    await assertSucceeds(updateDoc(doc(a, "servers", "s1", "channels", "news"), { readPublic: false }));
    await assertFails(getDocs(collection(ctx("dave"), "servers", "s1", "channels", "news", "messages")));
    // Onboarding picks (tags) can unlock posting: dave picks the helper option.
    await assertSucceeds(setDoc(doc(a, "servers", "s1", "config", "onboarding"), { enabled: true, rolesEnabled: true, rolesTitle: "Pick", roleOptions: ["helper"], maxRoles: 1, notificationsEnabled: true, customizationsEnabled: true, updatedAt: ts() }));
    await assertFails(updateDoc(doc(ctx("dave"), "servers", "s1", "members", "dave"), { tags: ["admin"] }));
    await assertSucceeds(updateDoc(doc(ctx("dave"), "servers", "s1", "members", "dave"), { tags: ["helper"] }));
    await assertSucceeds(post("dave", "d2"));
  });
});
