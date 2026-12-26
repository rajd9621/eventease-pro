/* ============================================================
   EventEase Pro — Firebase Web Modular SDK helper (zero-build ESM)
   Loads /firebase-applet-config.json and uses firestoreDatabaseId explicitly.
   ============================================================ */

import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/11.4.0/firebase-app.js";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut
} from "https://www.gstatic.com/firebasejs/11.4.0/firebase-auth.js";
import {
  getFirestore,
  doc,
  getDocFromServer,
  setDoc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.4.0/firebase-firestore.js";

const OperationType = {
  CREATE: "create",
  UPDATE: "update",
  DELETE: "delete",
  LIST: "list",
  GET: "get",
  WRITE: "write"
};

let initPromise = null;
let firebaseApp = null;
let firebaseAuth = null;
let firebaseDb = null;
const googleProvider = new GoogleAuthProvider();

function handleFirestoreError(error, operationType, path) {
  const user = firebaseAuth?.currentUser;
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: user?.uid || null,
      email: user?.email || null,
      emailVerified: user?.emailVerified ?? null,
      isAnonymous: user?.isAnonymous ?? null,
      tenantId: user?.tenantId || null,
      providerInfo: (user?.providerData || []).map((p) => ({
        providerId: p.providerId,
        email: p.email
      }))
    },
    operationType,
    path
  };
  console.error("Firestore Error: ", JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function initFirebase() {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    const res = await fetch("/firebase-applet-config.json");
    if (!res.ok) throw new Error("Firebase configuration unavailable");
    const cfg = await res.json();
    firebaseApp = getApps().length ? getApp() : initializeApp(cfg);
    firebaseAuth = getAuth(firebaseApp);
    firebaseDb = getFirestore(firebaseApp, cfg.firestoreDatabaseId);
    try {
      await getDocFromServer(doc(firebaseDb, "test", "connection"));
    } catch (error) {
      if (error instanceof Error && error.message.includes("the client is offline")) {
        console.error("Please check your Firebase configuration.");
      }
    }
    return { app: firebaseApp, auth: firebaseAuth, db: firebaseDb };
  })();
  return initPromise;
}

window.EventEaseFirebase = {
  init: initFirebase,
  async signInWithGoogle() {
    const { auth, db } = await initFirebase();
    const cred = await signInWithPopup(auth, googleProvider);
    const idToken = await cred.user.getIdToken();
    try {
      const profilePath = `users/${cred.user.uid}`;
      await setDoc(
        doc(db, "users", cred.user.uid),
        {
          uid: cred.user.uid,
          name: (cred.user.displayName || cred.user.email || "Customer").slice(0, 120),
          email: (cred.user.email || "").slice(0, 180),
          phone: (cred.user.phoneNumber || "").slice(0, 20),
          role: "citizen",
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        },
        { merge: true }
      );
    } catch (err) {
      // Non-fatal if rules deny overwrite on existing admin/role fields
      console.warn("Firebase profile sync skipped:", err?.message || err);
    }
    return { user: cred.user, idToken };
  },
  async signOut() {
    try {
      const { auth } = await initFirebase();
      await signOut(auth);
    } catch {
      // ignore
    }
  },
  async syncPaymentSettings(settings) {
    try {
      const { auth, db } = await initFirebase();
      if (!auth.currentUser) return;
      await setDoc(doc(db, "settings", "payment"), {
        qrImageUrl: String(settings.qrImageUrl || "").slice(0, 300),
        upiId: String(settings.upiId || "").slice(0, 120),
        payeeName: String(settings.payeeName || "").slice(0, 120),
        note: String(settings.note || "").slice(0, 400),
        updatedAt: serverTimestamp()
      });
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, "settings/payment");
      } catch {
        // non-fatal mirror
      }
    }
  },
  OperationType,
  handleFirestoreError
};

initFirebase().catch(() => {
  // Handled gracefully when offline
});
