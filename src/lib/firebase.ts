import { getAnalytics, isSupported, type Analytics } from 'firebase/analytics';
import { getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import { getDatabase, type Database } from 'firebase/database';

export const firebaseConfig = {
  apiKey: 'AIzaSyCM_mbh_7gSzMgzBhP_SSiuVYnF7uJKUUU',
  authDomain: 'smart-healthcare-32501.firebaseapp.com',
  databaseURL:
    'https://smart-healthcare-32501-default-rtdb.asia-southeast1.firebasedatabase.app',
  projectId: 'smart-healthcare-32501',
  storageBucket: 'smart-healthcare-32501.firebasestorage.app',
  messagingSenderId: '506471033954',
  appId: '1:506471033954:web:c26c9c880286798e03753b',
  measurementId: 'G-EQVDLWR123',
};

export const firebaseApp: FirebaseApp =
  getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);

export const rtdb: Database = getDatabase(firebaseApp);

let analyticsPromise: Promise<Analytics | null> | null = null;

export function getFirebaseAnalytics(): Promise<Analytics | null> {
  if (typeof window === 'undefined') return Promise.resolve(null);
  if (!analyticsPromise) {
    analyticsPromise = isSupported()
      .then((supported) => (supported ? getAnalytics(firebaseApp) : null))
      .catch(() => null);
  }
  return analyticsPromise;
}
