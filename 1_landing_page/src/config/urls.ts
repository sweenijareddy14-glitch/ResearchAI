export interface AppUrlEnv {
  VITE_AUTH_URL?: string;
  VITE_CHAT_URL?: string;
  VITE_LANDING_URL?: string;
  VITE_API_URL?: string;
  PROD?: boolean;
}

function trimTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

function isLocalhostUrl(url: string): boolean {
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(url);
}

function shouldUseConfiguredUrl(url: string, env: AppUrlEnv): boolean {
  if (!url) return false;
  if (!isLocalhostUrl(url)) return true;
  if (env.PROD) return false;
  if (typeof window !== 'undefined') {
    const { hostname, port } = window.location;
    if (
      (hostname !== 'localhost' && hostname !== '127.0.0.1') ||
      port === '3000' ||
      port === ''
    ) {
      return false;
    }
  }
  return true;
}

export function getAuthBaseUrl(env: AppUrlEnv = import.meta.env): string {
  const configured = (env.VITE_AUTH_URL || '').trim();
  if (shouldUseConfiguredUrl(configured, env)) {
    return trimTrailingSlash(configured);
  }
  // Same-origin fallback (never hardcoded to localhost in production)
  return '/auth';
}

export function getChatBaseUrl(env: AppUrlEnv = import.meta.env): string {
  const configured = (env.VITE_CHAT_URL || '').trim();
  if (shouldUseConfiguredUrl(configured, env)) {
    return trimTrailingSlash(configured);
  }
  return '/chat';
}

export function getApiBaseUrl(env: AppUrlEnv = import.meta.env): string {
  const configured = (env.VITE_API_URL || '').trim();
  if (shouldUseConfiguredUrl(configured, env)) {
    return trimTrailingSlash(configured);
  }
  return '';
}

export function buildAuthRedirectUrl(
  mode: 'signin' | 'signup' | 'reset',
  redirectTo?: string,
  env: AppUrlEnv = import.meta.env
): string {
  const base = getAuthBaseUrl(env);
  const params = new URLSearchParams({ mode });
  if (redirectTo) {
    params.set('redirect', redirectTo);
  }
  return `${base}/?${params.toString()}`;
}

export function buildChatRedirectUrl(
  handoffTicket?: string,
  env: AppUrlEnv = import.meta.env
): string {
  const base = getChatBaseUrl(env);
  if (handoffTicket) {
    const params = new URLSearchParams({ handoff: handoffTicket });
    return `${base}/?${params.toString()}`;
  }
  return `${base}/`;
}

export function isCrossOriginUrl(
  url: string,
  currentOrigin?: string
): boolean {
  if (!url.startsWith('http://') && !url.startsWith('https://')) {
    return false;
  }
  if (!currentOrigin) return true;
  try {
    return new URL(url).origin !== currentOrigin;
  } catch {
    return false;
  }
}
