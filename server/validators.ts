export const VALID_TONES = ['Normal', 'Concise', 'Detailed'] as const;
export type ToneOption = (typeof VALID_TONES)[number];

export const VALID_THINK_MODES = [
  'Deep Think',
  'Fast Reply',
  'Forecast Sim',
] as const;
export type ThinkModeOption = (typeof VALID_THINK_MODES)[number];

export const VALID_PROJECT_STATUSES = ['active', 'archived'] as const;
export type ProjectStatus = (typeof VALID_PROJECT_STATUSES)[number];

export const VALID_FINDING_KINDS = ['bookmark', 'finding', 'citation'] as const;
export type FindingKind = (typeof VALID_FINDING_KINDS)[number];

export const VALID_DOCUMENT_SOURCES = ['upload', 'article', 'note', 'url'] as const;
export type DocumentSourceType = (typeof VALID_DOCUMENT_SOURCES)[number];

export const VALID_PLANS = ['free', 'pro', 'team'] as const;
export type SubscriptionPlan = (typeof VALID_PLANS)[number];

export const VALID_PLAN_STATUSES = ['active', 'trialing', 'canceled'] as const;
export type SubscriptionStatus = (typeof VALID_PLAN_STATUSES)[number];

export const RESEARCH_LIBRARY_LIMIT = 25;

const ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isValidId(value: unknown): value is string {
  return typeof value === 'string' && ID_PATTERN.test(value);
}

export function isValidEmail(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.trim().length >= 3 &&
    value.trim().length <= 254 &&
    EMAIL_PATTERN.test(value.trim())
  );
}

export function validatePasswordStrength(password: unknown): {
  valid: boolean;
  error?: string;
} {
  if (typeof password !== 'string' || password.length < 8) {
    return {
      valid: false,
      error: 'Password must contain at least 8 characters.',
    };
  }
  if (password.length > 128) {
    return {
      valid: false,
      error: 'Password must be at most 128 characters.',
    };
  }
  return { valid: true };
}

export function sanitizeString(
  value: unknown,
  maxLength: number,
  fallback = ''
): string {
  if (typeof value !== 'string') return fallback;
  return value.trim().slice(0, maxLength);
}

export function isValidTone(value: unknown): value is ToneOption {
  return (
    typeof value === 'string' &&
    (VALID_TONES as readonly string[]).includes(value)
  );
}

export function isValidThinkMode(value: unknown): value is ThinkModeOption {
  return (
    typeof value === 'string' &&
    (VALID_THINK_MODES as readonly string[]).includes(value)
  );
}

export function isValidProjectStatus(value: unknown): value is ProjectStatus {
  return (
    typeof value === 'string' &&
    (VALID_PROJECT_STATUSES as readonly string[]).includes(value)
  );
}

export function isValidFindingKind(value: unknown): value is FindingKind {
  return (
    typeof value === 'string' &&
    (VALID_FINDING_KINDS as readonly string[]).includes(value)
  );
}

export function isValidDocumentSource(
  value: unknown
): value is DocumentSourceType {
  return (
    typeof value === 'string' &&
    (VALID_DOCUMENT_SOURCES as readonly string[]).includes(value)
  );
}

export function isValidPlan(value: unknown): value is SubscriptionPlan {
  return (
    typeof value === 'string' &&
    (VALID_PLANS as readonly string[]).includes(value)
  );
}

export function isValidPlanStatus(value: unknown): value is SubscriptionStatus {
  return (
    typeof value === 'string' &&
    (VALID_PLAN_STATUSES as readonly string[]).includes(value)
  );
}

export function isValidHttpUrl(rawUrl: unknown): boolean {
  if (typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 1000) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function normalizeSourceUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    const pathname =
      parsed.pathname.length > 1 && parsed.pathname.endsWith('/')
        ? parsed.pathname.slice(0, -1)
        : parsed.pathname === '/'
          ? ''
          : parsed.pathname;
    return `${parsed.protocol.toLowerCase()}//${parsed.host.toLowerCase()}${pathname}${parsed.search}`;
  } catch {
    return trimmed.toLowerCase().replace(/\/+$/, '');
  }
}

export function isLibraryResource(doc: { sourceType?: unknown }): boolean {
  return doc.sourceType !== 'note';
}

export function findDuplicateLibraryDocument(
  existingDocs: Array<{
    title?: unknown;
    fileName?: unknown;
    sizeBytes?: unknown;
    sourceType?: unknown;
    sourceUrl?: unknown;
    projectId?: unknown;
  }>,
  candidate: {
    title: string;
    fileName?: string;
    sizeBytes?: number;
    sourceType: DocumentSourceType;
    sourceUrl?: string;
    projectId?: string;
  }
): string | null {
  if (candidate.sourceType === 'note') return null;
  const normalizedUrl = candidate.sourceUrl
    ? normalizeSourceUrl(candidate.sourceUrl)
    : '';
  const normalizedTitle = candidate.title.trim().toLowerCase();
  const normalizedFileName = (candidate.fileName || '').trim().toLowerCase();

  for (const doc of existingDocs) {
    if (!isLibraryResource(doc)) continue;
    const existingUrl =
      typeof doc.sourceUrl === 'string' && doc.sourceUrl
        ? normalizeSourceUrl(doc.sourceUrl)
        : '';
    if (normalizedUrl && existingUrl && normalizedUrl === existingUrl) {
      return 'This URL is already saved in your Research Library.';
    }
    if (
      candidate.sourceType === 'upload' &&
      doc.sourceType === 'upload' &&
      normalizedFileName &&
      typeof doc.fileName === 'string' &&
      doc.fileName.trim().toLowerCase() === normalizedFileName &&
      Number(doc.sizeBytes || 0) === Number(candidate.sizeBytes || 0)
    ) {
      return 'This file is already saved in your Research Library.';
    }
    if (
      !normalizedUrl &&
      candidate.sourceType !== 'upload' &&
      typeof doc.title === 'string' &&
      doc.title.trim().toLowerCase() === normalizedTitle &&
      doc.sourceType === candidate.sourceType &&
      String(doc.projectId || '') === String(candidate.projectId || '')
    ) {
      return 'An item with this title already exists in your Research Library.';
    }
  }
  return null;
}

export function sanitizeTags(tags: unknown): string[] {
  if (!Array.isArray(tags)) return [];
  return tags
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim().slice(0, 40))
    .filter(Boolean)
    .slice(0, 10);
}

export const ALLOWED_UPLOAD_MIME_TYPES = new Set([
  'text/plain',
  'text/markdown',
  'text/csv',
  'application/json',
  'application/pdf',
]);

export function isAllowedUploadFile(
  mimeType: string,
  fileName: string
): boolean {
  if (ALLOWED_UPLOAD_MIME_TYPES.has(mimeType)) return true;
  const lower = fileName.toLowerCase();
  return (
    lower.endsWith('.txt') ||
    lower.endsWith('.md') ||
    lower.endsWith('.csv') ||
    lower.endsWith('.json') ||
    lower.endsWith('.pdf')
  );
}

export function isSafeRedirectUrl(
  target: string,
  allowedOrigins: string[]
): boolean {
  if (!target) return false;
  if (target.startsWith('/') && !target.startsWith('//')) return true;
  try {
    const parsed = new URL(target);
    return allowedOrigins.includes(parsed.origin);
  } catch {
    return false;
  }
}
