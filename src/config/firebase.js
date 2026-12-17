// src/config/firebase.js
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, initializeAuth, getAuth, browserSessionPersistence, inMemoryPersistence } from "firebase/auth";
import { connectFirestoreEmulator, getFirestore, initializeFirestore } from "firebase/firestore";
import { shouldForceFirestoreLongPollingForCurrentBrowser } from "../utils/firestoreTransport";

// --- Firebase Config ---
const originalConfig = {
  apiKey: "AIzaSyDqeHT2J9Z69k88-clPwKyuywg1TSpojYM",
  authDomain: "cyjsituation-analysis.firebaseapp.com",
  projectId: "cyjsituation-analysis",
  storageBucket: "cyjsituation-analysis.firebasestorage.app",
  messagingSenderId: "139860745126",
  appId: "1:139860745126:web:4539176a4cf73ae4480d67",
  measurementId: "G-L9DVME64VK",
};

const LOCAL_EMULATOR_PROJECT_ID = "demo-drcyj-activity-sales";
const localEmulatorRequested = import.meta.env.VITE_DRCYJ_LOCAL_EMULATOR === "1";
const browserHostname = typeof window === "undefined" ? "" : window.location.hostname;
const browserIsLoopback = browserHostname === "localhost" || browserHostname === "127.0.0.1";
const isLocalEmulatorMode = localEmulatorRequested;

if (localEmulatorRequested && (!import.meta.env.DEV || !browserIsLoopback)) {
  throw new Error("DRCYJ local emulator mode requires a Vite dev loopback origin");
}

const localEmulatorConfig = {
  apiKey: "demo-local-emulator-key",
  authDomain: `${LOCAL_EMULATOR_PROJECT_ID}.local`,
  projectId: LOCAL_EMULATOR_PROJECT_ID,
  appId: "drcyj-local-emulator",
};

// 處理全域變數注入的情況
const firebaseConfig = isLocalEmulatorMode
  ? localEmulatorConfig
  : typeof window !== "undefined" && window.__firebase_config
    ? JSON.parse(window.__firebase_config)
    : typeof __firebase_config !== "undefined"
    ? JSON.parse(__firebase_config)
    : originalConfig;

const app = initializeApp(firebaseConfig);
const canNotifyOtherTabs = (() => {
  try { const probe = new BroadcastChannel("drcyj.logout.probe"); probe.close(); return true; } catch { /* Try storage events below. */ }
  try {
    const key = "drcyj.logout.storage-probe";
    localStorage.setItem(key, "1");
    localStorage.removeItem(key);
    return true;
  } catch { return false; }
})();
// Keep shared Firebase persistence when cross-tab logout notification is not available.
const auth = canNotifyOtherTabs ? initializeAuth(app, { persistence: [browserSessionPersistence, inMemoryPersistence] }) : getAuth(app);
const forceLongPolling = shouldForceFirestoreLongPollingForCurrentBrowser();
const db = forceLongPolling
  ? initializeFirestore(app, {
      // iPhone / iPad WebKit compatibility:
      // the default WebChannel path can delay server-backed Firestore delivery.
      experimentalForceLongPolling: true,
    })
  : getFirestore(app);

if (isLocalEmulatorMode) {
  connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  connectFirestoreEmulator(db, "127.0.0.1", 8080);
}

// 處理 appId 邏輯
const rawAppId =
  typeof window !== "undefined" && window.__app_id
    ? window.__app_id
    : typeof __app_id !== "undefined"
    ? __app_id
    : "default-app-id";
    
const appId = rawAppId.replace(/\//g, "_");

export { app, auth, db, appId, isLocalEmulatorMode };
