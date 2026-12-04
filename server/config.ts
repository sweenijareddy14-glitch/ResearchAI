import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

export interface FirebaseAppletConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId: string;
  storageBucket?: string;
  messagingSenderId?: string;
}

function loadFirebaseConfig(): FirebaseAppletConfig {
  const configPath = path.resolve(rootDir, 'firebase-applet-config.json');
  let fileConfig: Partial<FirebaseAppletConfig> = {};
  if (fs.existsSync(configPath)) {
    fileConfig = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
  }

  return {
    projectId: process.env.FIREBASE_PROJECT_ID || fileConfig.projectId || '',
    appId: process.env.FIREBASE_APP_ID || fileConfig.appId || '',
    apiKey: process.env.FIREBASE_API_KEY || fileConfig.apiKey || '',
    authDomain: process.env.FIREBASE_AUTH_DOMAIN || fileConfig.authDomain || '',
    firestoreDatabaseId:
      process.env.FIREBASE_DATABASE_ID ||
      fileConfig.firestoreDatabaseId ||
      '(default)',
    storageBucket: fileConfig.storageBucket,
    messagingSenderId: fileConfig.messagingSenderId,
  };
}

export const firebaseConfig = loadFirebaseConfig();

// Session signing secret: uses SESSION_SECRET env var when configured,
// otherwise derives an ephemeral cryptographically random key for this process.
const ephemeralSecret = crypto.randomBytes(32).toString('hex');
export const SESSION_SECRET = process.env.SESSION_SECRET || ephemeralSecret;
export const SESSION_COOKIE_NAME = 'research_ai_session';
export const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 5; // 5 days

export function getAllowedOrigins(): string[] {
  const raw = process.env.CORS_ALLOWED_ORIGINS || '';
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}
