import { initializeApp } from "firebase/app";
import { getAnalytics, isSupported } from "firebase/analytics";
import {
  browserLocalPersistence,
  browserPopupRedirectResolver,
  indexedDBLocalPersistence,
  connectAuthEmulator,
  initializeAuth,
} from "firebase/auth";
import { connectFirestoreEmulator, initializeFirestore, memoryLocalCache, persistentLocalCache, persistentMultipleTabManager } from "firebase/firestore";
import { connectStorageEmulator, getStorage } from "firebase/storage";

const firebaseConfig = {
  apiKey: "AIzaSyDPW-AGqfZH3VunwghOQJ7iVmRIOgyIAXk",
  authDomain: "webify-studio.firebaseapp.com",
  projectId: "webify-studio",
  storageBucket: "webify-studio.firebasestorage.app",
  messagingSenderId: "775459076510",
  appId: "1:775459076510:web:bb23524ca0c78052403e8f",
  measurementId: "G-WV96N9KKEP",
};

/** Local development against the Firebase emulators (vite --mode emulator). */
export const useEmulators = import.meta.env.VITE_FIREBASE_EMULATORS === "1";

export const isElectron = typeof window !== "undefined" && !!window.chatify;

export const app = initializeApp(firebaseConfig);

// In Electron we never use popups/redirects (Google sign-in goes through the
// system browser), so the popup resolver is only attached in a normal browser.
export const auth = initializeAuth(app, {
  persistence: [indexedDBLocalPersistence, browserLocalPersistence],
  ...(isElectron ? {} : { popupRedirectResolver: browserPopupRedirectResolver }),
});

export const db = initializeFirestore(app, {
  localCache: useEmulators ? memoryLocalCache() : persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
});

export const storage = getStorage(app);

if (useEmulators) {
  connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  connectFirestoreEmulator(db, "127.0.0.1", 8080);
  connectStorageEmulator(storage, "127.0.0.1", 9199);
}

if (!useEmulators) isSupported()
  .then((yes) => {
    if (yes) getAnalytics(app);
  })
  .catch(() => {});
