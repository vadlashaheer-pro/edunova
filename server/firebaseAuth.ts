import fs from 'fs';
import path from 'path';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';

interface FirebaseAppletConfig {
  projectId?: string;
  firestoreDatabaseId?: string;
}

let cachedConfig: FirebaseAppletConfig | null = null;
let adminReady = false;

function loadFirebaseConfig(): FirebaseAppletConfig | null {
  if (cachedConfig !== null) return cachedConfig;
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) {
      cachedConfig = {};
      return cachedConfig;
    }
    const raw = fs.readFileSync(configPath, 'utf-8');
    const parsed = JSON.parse(raw) as FirebaseAppletConfig;
    cachedConfig = parsed;
    return cachedConfig;
  } catch {
    cachedConfig = {};
    return cachedConfig;
  }
}

export function isServerFirebaseConfigured(): boolean {
  const cfg = loadFirebaseConfig();
  return Boolean(cfg?.projectId && cfg.projectId !== 'remixed-project-id');
}

function ensureAdminApp() {
  const cfg = loadFirebaseConfig();
  if (!cfg?.projectId || cfg.projectId === 'remixed-project-id') {
    return null;
  }
  if (adminReady && getApps().length > 0) {
    return getApp();
  }
  const app =
    getApps().length > 0
      ? getApp()
      : initializeApp({
          projectId: cfg.projectId,
        });
  adminReady = true;
  return app;
}

/**
 * Cryptographically verifies a Firebase ID token using Google's public JWK keys.
 * Does NOT require IAM roles or service account keys (works on Starter Tier and user-owned projects).
 */
export async function verifyFirebaseIdToken(idToken: string): Promise<{
  uid: string;
  email: string;
  emailVerified: boolean;
  name: string;
  provider: 'firebase_google' | 'firebase_email';
} | null> {
  if (!idToken || idToken.split('.').length !== 3) return null;
  const app = ensureAdminApp();
  if (!app) return null;

  try {
    const decoded: DecodedIdToken = await getAuth(app).verifyIdToken(idToken);
    const email = (decoded.email || '').trim().toLowerCase();
    if (!decoded.uid || !email) return null;
    const signInProvider = decoded.firebase?.sign_in_provider || '';
    const provider: 'firebase_google' | 'firebase_email' =
      signInProvider === 'google.com' ? 'firebase_google' : 'firebase_email';
    return {
      uid: decoded.uid,
      email,
      emailVerified: Boolean(decoded.email_verified),
      name: (decoded.name || email.split('@')[0] || 'EduNova Learner').trim().slice(0, 80),
      provider,
    };
  } catch {
    return null;
  }
}
