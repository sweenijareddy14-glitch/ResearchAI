import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import {
  firebaseConfig,
  SESSION_COOKIE_NAME,
  SESSION_SECRET,
  SESSION_TTL_MS,
} from './config.js';

export interface AuthenticatedUser {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
  emailVerified: boolean;
  provider: 'password' | 'google.com' | 'github.com';
  idToken?: string;
}

interface SessionPayload {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
  emailVerified: boolean;
  provider: 'password' | 'google.com' | 'github.com';
  iat: number;
  exp: number;
}

interface HandoffEntry {
  user: AuthenticatedUser;
  idToken: string;
  expiresAt: number;
}

const FIREBASE_JWKS = createRemoteJWKSet(
  new URL(
    'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'
  )
);

// Single-use short-lived handoff tickets for cross-origin redirects
const handoffTickets = new Map<string, HandoffEntry>();

function pruneExpiredTickets() {
  const now = Date.now();
  for (const [key, entry] of handoffTickets.entries()) {
    if (entry.expiresAt <= now) {
      handoffTickets.delete(key);
    }
  }
}

function mapProvider(
  signInProvider?: string
): 'password' | 'google.com' | 'github.com' {
  if (signInProvider === 'google.com') return 'google.com';
  if (signInProvider === 'github.com') return 'github.com';
  return 'password';
}

export async function verifyFirebaseIdToken(
  idToken: string
): Promise<AuthenticatedUser> {
  if (!firebaseConfig.projectId) {
    throw new Error('Firebase projectId is not configured on the server.');
  }

  const { payload } = await jwtVerify(idToken, FIREBASE_JWKS, {
    issuer: `https://securetoken.google.com/${firebaseConfig.projectId}`,
    audience: firebaseConfig.projectId,
  });

  const uid =
    typeof payload.user_id === 'string'
      ? payload.user_id
      : typeof payload.sub === 'string'
        ? payload.sub
        : '';

  if (!uid) {
    throw new Error('Invalid Firebase ID token: missing user_id.');
  }

  const email = typeof payload.email === 'string' ? payload.email : '';
  const displayName =
    typeof payload.name === 'string' && payload.name.trim()
      ? payload.name.trim()
      : email
        ? email.split('@')[0]
        : 'Researcher';
  const photoURL = typeof payload.picture === 'string' ? payload.picture : '';
  const emailVerified = Boolean(payload.email_verified);
  const firebaseClaim = payload.firebase as
    | { sign_in_provider?: string }
    | undefined;
  const provider = mapProvider(firebaseClaim?.sign_in_provider);

  return {
    uid,
    email,
    displayName,
    photoURL,
    emailVerified,
    provider,
    idToken,
  };
}

export function signSessionToken(user: AuthenticatedUser): string {
  const now = Date.now();
  const payload: SessionPayload = {
    uid: user.uid,
    email: user.email,
    displayName: user.displayName,
    photoURL: user.photoURL,
    emailVerified: user.emailVerified,
    provider: user.provider,
    iat: now,
    exp: now + SESSION_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf-8').toString(
    'base64url'
  );
  const signature = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${signature}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  if (!token || !token.includes('.')) return null;
  const [encoded, signature] = token.split('.');
  if (!encoded || !signature) return null;

  const expected = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');

  const sigBuf = Buffer.from(signature);
  const expBuf = Buffer.from(expected);
  if (
    sigBuf.length !== expBuf.length ||
    !crypto.timingSafeEqual(sigBuf, expBuf)
  ) {
    return null;
  }

  try {
    const decoded = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf-8')
    ) as SessionPayload;
    if (!decoded.uid || typeof decoded.exp !== 'number') return null;
    if (decoded.exp <= Date.now()) return null;
    return decoded;
  } catch {
    return null;
  }
}

export function setSessionCookie(
  req: Request,
  res: Response,
  user: AuthenticatedUser
) {
  const signed = signSessionToken(user);
  const isSecure =
    req.secure || req.headers['x-forwarded-proto'] === 'https';

  res.cookie(SESSION_COOKIE_NAME, signed, {
    httpOnly: true,
    sameSite: isSecure ? 'none' : 'lax',
    secure: isSecure,
    maxAge: SESSION_TTL_MS,
    path: '/',
  });
}

export function clearSessionCookie(req: Request, res: Response) {
  const isSecure =
    req.secure || req.headers['x-forwarded-proto'] === 'https';
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: isSecure ? 'none' : 'lax',
    secure: isSecure,
    path: '/',
  });
}

export function createHandoffTicket(
  user: AuthenticatedUser,
  idToken: string
): string {
  pruneExpiredTickets();
  const ticket = crypto.randomBytes(24).toString('base64url');
  handoffTickets.set(ticket, {
    user,
    idToken,
    expiresAt: Date.now() + 60_000, // 60 seconds single-use
  });
  return ticket;
}

export function consumeHandoffTicket(ticket: string): HandoffEntry | null {
  pruneExpiredTickets();
  const entry = handoffTickets.get(ticket);
  if (!entry) return null;
  handoffTickets.delete(ticket);
  if (entry.expiresAt <= Date.now()) return null;
  return entry;
}

export interface AuthedRequest extends Request {
  user?: AuthenticatedUser;
}

export async function resolveAuthFromRequest(
  req: Request
): Promise<AuthenticatedUser | null> {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const idToken = authHeader.slice(7).trim();
    if (idToken) {
      return verifyFirebaseIdToken(idToken);
    }
  }

  const cookieToken = req.cookies?.[SESSION_COOKIE_NAME];
  if (typeof cookieToken === 'string' && cookieToken) {
    const session = verifySessionToken(cookieToken);
    if (session) {
      return {
        uid: session.uid,
        email: session.email,
        displayName: session.displayName,
        photoURL: session.photoURL,
        emailVerified: session.emailVerified,
        provider: session.provider,
      };
    }
  }

  return null;
}

export async function requireAuth(
  req: AuthedRequest,
  res: Response,
  next: NextFunction
) {
  try {
    const user = await resolveAuthFromRequest(req);
    if (!user) {
      return res.status(401).json({
        error: 'Authentication required. Please sign in to access this resource.',
      });
    }
    req.user = user;
    return next();
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Invalid or expired authentication token.';
    return res.status(401).json({ error: message });
  }
}
