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

export function getChatBaseUrl(): string {
  const configured = (import.meta.env.VITE_CHAT_URL || '').trim();
  if (shouldUseConfiguredUrl(configured)) return trimTrailingSlash(configured);
  return '/chat';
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

export function isCrossOriginUrl(url: string): boolean {
  if (!url.startsWith('http://') && !url.startsWith('https://')) {
    return false;
  }
  try {
    return new URL(url).origin !== window.location.origin;
  } catch {
    return false;
  }
}

export function buildWorkspaceRedirectUrl(
  requestedRedirect?: string | null,
  handoffTicket?: string
): string {
  const defaultChat = `${getChatBaseUrl()}/`;
  let target = defaultChat;

  if (requestedRedirect) {
    if (requestedRedirect.startsWith('/') && !requestedRedirect.startsWith('//')) {
      target = requestedRedirect;
    } else {
      try {
        const parsed = new URL(requestedRedirect);
        const chatOrigin = getChatBaseUrl().startsWith('http')
          ? new URL(getChatBaseUrl()).origin
          : window.location.origin;
        if (parsed.origin === window.location.origin || parsed.origin === chatOrigin) {
          target = parsed.toString();
        }
      } catch {
        target = defaultChat;
      }
    }
  }

  if (handoffTicket) {
    const url = new URL(target, window.location.origin);
    url.searchParams.set('handoff', handoffTicket);
    return url.toString();
  }

  return target;
}
