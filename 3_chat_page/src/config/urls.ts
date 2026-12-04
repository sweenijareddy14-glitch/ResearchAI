function trimTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

function isLocalhostUrl(url: string): boolean {
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(url);
}

function shouldUseConfiguredUrl(url: string): boolean {
  if (!url) return false;
  if (!isLocalhostUrl(url)) return true;
  if (import.meta.env.PROD) return false;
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

export function getAuthBaseUrl(): string {
  const configured = (import.meta.env.VITE_AUTH_URL || '').trim();
  if (shouldUseConfiguredUrl(configured)) return trimTrailingSlash(configured);
  return '/auth';
}

export function getLandingBaseUrl(): string {
  const configured = (import.meta.env.VITE_LANDING_URL || '').trim();
  if (shouldUseConfiguredUrl(configured)) return trimTrailingSlash(configured);
  return '/';
}

export function getApiBaseUrl(): string {
  const configured = (import.meta.env.VITE_API_URL || '').trim();
  if (shouldUseConfiguredUrl(configured)) return trimTrailingSlash(configured);
  return '';
}

export function buildSignInRedirectUrl(): string {
  const authBase = getAuthBaseUrl();
  const params = new URLSearchParams({
    mode: 'signin',
    redirect: window.location.href,
  });
  return `${authBase}/?${params.toString()}`;
}
