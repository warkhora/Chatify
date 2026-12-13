import { initializeApp } from "firebase/app";
import { getAnalytics, isSupported } from "firebase/analytics";
import {
  browserLocalPersistence,
  browserPopupRedirectResolver,
  indexedDBLocalPersistence,
  initializeAuth,
} from "firebase/auth";
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager } from "firebase/firestore";
import { getStorage } from "firebase/storage";

const firebaseConfig = {
  apiKey: "AIzaSyDPW-AGqfZH3VunwghOQJ7iVmRIOgyIAXk",
  authDomain: "webify-studio.firebaseapp.com",
  projectId: "webify-studio",
  storageBucket: "webify-studio.firebasestorage.app",
  messagingSenderId: "775459076510",
  appId: "1:775459076510:web:bb23524ca0c78052403e8f",
  measurementId: "G-WV96N9KKEP",
};

export const isElectron = typeof window !== "undefined" && !!window.chatify;

export const app = initializeApp(firebaseConfig);

// In Electron we never use popups/redirects (Google sign-in goes through the
// system browser), so the popup resolver is only attached in a normal browser.
export const auth = initializeAuth(app, {
  persistence: [indexedDBLocalPersistence, browserLocalPersistence],
  ...(isElectron ? {} : { popupRedirectResolver: browserPopupRedirectResolver }),
});

export const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
});

export const storage = getStorage(app);

isSupported()
  .then((yes) => {
    if (yes) getAnalytics(app);
  })
  .catch(() => {});
