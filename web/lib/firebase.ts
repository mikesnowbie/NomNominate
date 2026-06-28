/**
 * Firebase client SDK initialization.
 *
 * Import this file only from Client Components ('use client') or client-side
 * utilities. For server-side use (Server Components, Route Handlers, Cloud
 * Functions), use firebase-admin instead.
 *
 * When NEXT_PUBLIC_USE_EMULATORS=true (set in .env.local for local dev),
 * all services connect to the Firebase Emulator Suite.
 */
import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import { getAuth, connectAuthEmulator, type Auth } from 'firebase/auth';
import { getFirestore, connectFirestoreEmulator, type Firestore } from 'firebase/firestore';
import { getFunctions, connectFunctionsEmulator, type Functions } from 'firebase/functions';

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

// Singleton: guard against multiple initialisations in dev (HMR / Fast Refresh).
let app: FirebaseApp;
let auth: Auth;
let db: Firestore;
let functions: Functions;

function getFirebaseApp(): FirebaseApp {
  if (!app) {
    app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApps()[0];
  }
  return app;
}

export function getClientAuth(): Auth {
  if (!auth) {
    auth = getAuth(getFirebaseApp());
    if (process.env.NEXT_PUBLIC_USE_EMULATORS === 'true') {
      connectAuthEmulator(auth, 'http://localhost:9099', { disableWarnings: true });
    }
  }
  return auth;
}

export function getClientDb(): Firestore {
  if (!db) {
    db = getFirestore(getFirebaseApp());
    if (process.env.NEXT_PUBLIC_USE_EMULATORS === 'true') {
      connectFirestoreEmulator(db, 'localhost', 8080);
    }
  }
  return db;
}

export function getClientFunctions(): Functions {
  if (!functions) {
    // us-east1 matches the Firestore database region chosen at project setup.
    functions = getFunctions(getFirebaseApp(), 'us-east1');
    if (process.env.NEXT_PUBLIC_USE_EMULATORS === 'true') {
      connectFunctionsEmulator(functions, 'localhost', 5001);
    }
  }
  return functions;
}
