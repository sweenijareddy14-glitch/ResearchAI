import type {
  ResearchConversation,
  ResearchDocument,
  ResearchProject,
  SavedFinding,
} from './api';

export type ViewMode =
  | 'hero'
  | 'chat'
  | 'overview'
  | 'projects'
  | 'project-workspace'
  | 'library'
  | 'saved'
  | 'settings';

export function isDistractionFreeChatView(view: ViewMode): boolean {
  return view === 'chat';
}

export interface RouteState {
  view: ViewMode;
  projectId?: string;
  conversationId?: string;
}

export const DEFAULT_RESEARCH_LIBRARY_LIMIT = 25;

export function parseChatRoute(pathname: string): RouteState {
  const clean = pathname.replace(/^\/chat/, '').replace(/\/+$/, '') || '/';
  if (clean === '/' || clean === '') {
    return { view: 'hero' };
  }
  if (clean === '/overview') {
    return { view: 'overview' };
  }
  if (clean === '/projects') {
    return { view: 'projects' };
  }
  if (clean.startsWith('/projects/')) {
    const rawId = decodeURIComponent(clean.slice('/projects/'.length));
    if (rawId && /^[a-zA-Z0-9_-]{1,128}$/.test(rawId)) {
      return { view: 'project-workspace', projectId: rawId };
    }
    return { view: 'projects' };
  }
  if (clean === '/library') {
    return { view: 'library' };
  }
  if (clean === '/saved') {
    return { view: 'saved' };
  }
  if (clean === '/settings') {
    return { view: 'settings' };
  }
  if (clean === '/thread') {
    return { view: 'chat' };
  }
  if (clean.startsWith('/session/')) {
    const rawId = decodeURIComponent(clean.slice('/session/'.length));
    if (rawId && /^[a-zA-Z0-9_-]{1,128}$/.test(rawId)) {
      return { view: 'chat', conversationId: rawId };
    }
    return { view: 'hero' };
  }
  return { view: 'hero' };
}

export function buildChatRoutePath(state: RouteState): string {
  switch (state.view) {
    case 'hero':
      return '/chat/';
    case 'chat':
      return state.conversationId
        ? `/chat/session/${encodeURIComponent(state.conversationId)}`
        : '/chat/thread';
    case 'overview':
      return '/chat/overview';
    case 'projects':
      return '/chat/projects';
    case 'project-workspace':
      return state.projectId
        ? `/chat/projects/${encodeURIComponent(state.projectId)}`
        : '/chat/projects';
    case 'library':
      return '/chat/library';
    case 'saved':
      return '/chat/saved';
    case 'settings':
      return '/chat/settings';
    default:
      return '/chat/';
  }
}

export function filterProjectScopedData(
  projectId: string,
  ownerId: string,
  data: {
    conversations: ResearchConversation[];
    documents: ResearchDocument[];
    savedFindings: SavedFinding[];
  }
) {
  const belongsToProject = (item: { projectId?: string; ownerId?: string }) =>
    item.projectId === projectId && (!ownerId || item.ownerId === ownerId);

  const conversations = data.conversations.filter(belongsToProject);
  const projectDocs = data.documents.filter(belongsToProject);
  const resources = projectDocs.filter((d) => d.sourceType !== 'note');
  const notes = projectDocs.filter((d) => d.sourceType === 'note');
  const findings = data.savedFindings.filter(belongsToProject);

  return {
    conversations,
    resources,
    notes,
    findings,
  };
}

export function getProjectMetrics(
  project: ResearchProject,
  ownerId: string,
  data: {
    conversations: ResearchConversation[];
    documents: ResearchDocument[];
    savedFindings: SavedFinding[];
  }
) {
  const scoped = filterProjectScopedData(project.id, ownerId, data);
  const timestamps = [
    project.updatedAt,
    project.createdAt,
    ...scoped.conversations.map((c) => c.updatedAt || c.createdAt),
    ...scoped.resources.map((r) => r.updatedAt || r.createdAt),
    ...scoped.notes.map((n) => n.updatedAt || n.createdAt),
    ...scoped.findings.map((f) => f.createdAt),
  ].filter((val): val is string => Boolean(val));

  timestamps.sort((a, b) => b.localeCompare(a));

  return {
    conversationsCount: scoped.conversations.length,
    resourcesCount: scoped.resources.length,
    notesCount: scoped.notes.length,
    findingsCount: scoped.findings.length,
    totalItemsCount:
      scoped.conversations.length +
      scoped.resources.length +
      scoped.notes.length +
      scoped.findings.length,
    lastUpdatedAt: timestamps[0] || project.updatedAt || project.createdAt || '',
  };
}

export function getLibraryResources(documents: ResearchDocument[]): ResearchDocument[] {
  return documents.filter((d) => d.sourceType !== 'note');
}

export function getLibraryQuota(
  documents: ResearchDocument[],
  limit = DEFAULT_RESEARCH_LIBRARY_LIMIT
) {
  const items = getLibraryResources(documents);
  return {
    used: items.length,
    limit,
    remaining: Math.max(0, limit - items.length),
    isFull: items.length >= limit,
  };
}

export function normalizeLibraryUrl(rawUrl: string): string {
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

export function detectDuplicateLibraryResource(
  documents: ResearchDocument[],
  candidate: {
    title: string;
    sourceType: 'upload' | 'article' | 'url';
    sourceUrl?: string;
    fileName?: string;
    sizeBytes?: number;
    projectId?: string;
  }
): string | null {
  const items = getLibraryResources(documents);
  const normUrl = candidate.sourceUrl
    ? normalizeLibraryUrl(candidate.sourceUrl)
    : '';
  const normTitle = candidate.title.trim().toLowerCase();
  const normFile = (candidate.fileName || '').trim().toLowerCase();

  for (const doc of items) {
    const docUrl = doc.sourceUrl ? normalizeLibraryUrl(doc.sourceUrl) : '';
    if (normUrl && docUrl && normUrl === docUrl) {
      return 'This article URL is already saved in your Research Library.';
    }
    if (
      candidate.sourceType === 'upload' &&
      doc.sourceType === 'upload' &&
      normFile &&
      doc.fileName.trim().toLowerCase() === normFile &&
      Number(doc.sizeBytes || 0) === Number(candidate.sizeBytes || 0)
    ) {
      return 'This file is already saved in your Research Library.';
    }
    if (
      !normUrl &&
      candidate.sourceType !== 'upload' &&
      doc.title.trim().toLowerCase() === normTitle &&
      doc.sourceType === candidate.sourceType &&
      String(doc.projectId || '') === String(candidate.projectId || '')
    ) {
      return 'A saved resource with this title already exists.';
    }
  }
  return null;
}

export function formatShortDate(iso?: string): string {
  if (!iso) return 'Just now';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Recent';
  return d.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export interface OverviewSummary {
  totalTrackedItems: number;
  totalMessages: number;
  libraryUsed: number;
  libraryPercent: number;
  allocations: Array<{
    label: string;
    count: number;
    percent: number;
  }>;
  summaryRows: Array<{
    id: string;
    name: string;
    sub: string;
    badge: string;
  }>;
}

export function computeOverviewSummary(input: {
  conversations: ResearchConversation[];
  projects: ResearchProject[];
  documents: ResearchDocument[];
  savedFindings: SavedFinding[];
  libraryLimit: number;
  tone: string;
  thinkMode: string;
}): OverviewSummary {
  const convCount = input.conversations.length;
  const projectCount = input.projects.length;
  const libraryUsed = getLibraryResources(input.documents).length;
  const notesCount = input.documents.filter((d) => d.sourceType === 'note').length;
  const findingsCount = input.savedFindings.length;
  const totalTrackedItems =
    convCount + projectCount + libraryUsed + findingsCount;
  const totalMessages = input.conversations.reduce(
    (sum, c) => sum + Number(c.messageCount || 0),
    0
  );
  const libraryLimit = Math.max(1, input.libraryLimit || DEFAULT_RESEARCH_LIBRARY_LIMIT);
  const libraryPercent = Math.min(100, Math.round((libraryUsed / libraryLimit) * 100));

  const pctOf = (count: number) =>
    totalTrackedItems > 0 ? Math.round((count / totalTrackedItems) * 100) : 0;

  return {
    totalTrackedItems,
    totalMessages,
    libraryUsed,
    libraryPercent,
    allocations: [
      { label: 'Research Conversations', count: convCount, percent: pctOf(convCount) },
      { label: 'Library Materials', count: libraryUsed, percent: pctOf(libraryUsed) },
      { label: 'Research Projects', count: projectCount, percent: pctOf(projectCount) },
      { label: 'Saved Findings & Bookmarks', count: findingsCount, percent: pctOf(findingsCount) },
    ],
    summaryRows: [
      {
        id: 'threads',
        name: 'Conversation Depth',
        sub: `${totalMessages} total messages across ${convCount} threads`,
        badge: `${convCount} active`,
      },
      {
        id: 'library',
        name: 'Research Library Capacity',
        sub: `${libraryUsed} of ${libraryLimit} resources (${notesCount} project notes)`,
        badge: `${libraryPercent}%`,
      },
      {
        id: 'assistant',
        name: 'Gemini Reasoning Profile',
        sub: `Tone: ${input.tone} · Mode: ${input.thinkMode}`,
        badge: 'Ready',
      },
      {
        id: 'findings',
        name: 'Bookmarked Insights',
        sub: `${findingsCount} findings & citations synced to Firestore`,
        badge: `${findingsCount} saved`,
      },
    ],
  };
}

export function unlinkProjectFromRecords<T extends { projectId?: string }>(
  records: T[],
  deletedProjectId: string
): T[] {
  let changed = false;
  const next = records.map((item) => {
    if (item.projectId === deletedProjectId) {
      changed = true;
      return { ...item, projectId: '' };
    }
    return item;
  });
  return changed ? next : records;
}

export type WorkspaceCollectionKey =
  | 'profile'
  | 'conversations'
  | 'projects'
  | 'documents'
  | 'savedFindings';

export function getCollectionErrorSummary(
  errors: Partial<Record<WorkspaceCollectionKey, string | null>>,
  keys: WorkspaceCollectionKey[]
): string | null {
  const messages: string[] = [];
  for (const key of keys) {
    const msg = errors[key];
    if (msg && !messages.includes(msg)) {
      messages.push(msg);
    }
  }
  return messages.length > 0 ? messages.join(' ') : null;
}

export const COMPOSER_MIN_HEIGHT_PX = 26;
export const COMPOSER_MAX_HEIGHT_PX = 168;

export function computeComposerTextareaHeight(
  scrollHeight: number,
  minHeight = COMPOSER_MIN_HEIGHT_PX,
  maxHeight = COMPOSER_MAX_HEIGHT_PX
): { height: number; shouldScroll: boolean } {
  const safeScroll = Number.isFinite(scrollHeight)
    ? Math.max(0, scrollHeight)
    : minHeight;
  const clamped = Math.min(
    maxHeight,
    Math.max(minHeight, Math.ceil(safeScroll))
  );
  return {
    height: clamped,
    shouldScroll: safeScroll > maxHeight,
  };
}
