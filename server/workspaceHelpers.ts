import { isLibraryResource, isValidId } from './validators.js';

export class HttpStatusError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'HttpStatusError';
    this.status = status;
  }
}

export interface ProjectUnlinkStore {
  getProject(projectId: string): Promise<Record<string, unknown> | null>;
  listOwnerItems(
    collection: 'conversations' | 'documents' | 'savedFindings',
    projectId: string
  ): Promise<Array<Record<string, unknown>>>;
  patchUnlink(
    collection: 'conversations' | 'documents' | 'savedFindings',
    id: string,
    includeUpdatedAt: boolean
  ): Promise<void>;
  deleteProject(projectId: string): Promise<void>;
}

export interface UnlinkAndDeleteResult {
  deleted: true;
  id: string;
  unlinked: {
    conversations: number;
    documents: number;
    savedFindings: number;
  };
}

async function patchInBatches(
  ids: string[],
  fn: (id: string) => Promise<void>,
  concurrency = 5
): Promise<void> {
  for (let i = 0; i < ids.length; i += concurrency) {
    const slice = ids.slice(i, i + concurrency);
    await Promise.all(slice.map((id) => fn(id)));
  }
}

export async function unlinkAndDeleteProject(params: {
  projectId: string;
  ownerUid: string;
  store: ProjectUnlinkStore;
}): Promise<UnlinkAndDeleteResult> {
  const { projectId, ownerUid, store } = params;

  const project = await store.getProject(projectId);
  if (!project) {
    throw new HttpStatusError(404, 'Project not found.');
  }
  if (project.ownerId !== ownerUid) {
    throw new HttpStatusError(
      403,
      'You do not have permission to delete this project.'
    );
  }

  const [conversations, documents, savedFindings] = await Promise.all([
    store.listOwnerItems('conversations', projectId),
    store.listOwnerItems('documents', projectId),
    store.listOwnerItems('savedFindings', projectId),
  ]);

  const convIds = conversations
    .filter(
      (c) =>
        String(c.projectId || '') === projectId &&
        typeof c.id === 'string' &&
        isValidId(c.id)
    )
    .map((c) => String(c.id));

  const docIds = documents
    .filter(
      (d) =>
        String(d.projectId || '') === projectId &&
        typeof d.id === 'string' &&
        isValidId(d.id)
    )
    .map((d) => String(d.id));

  const findingIds = savedFindings
    .filter(
      (f) =>
        String(f.projectId || '') === projectId &&
        typeof f.id === 'string' &&
        isValidId(f.id)
    )
    .map((f) => String(f.id));

  // Unlink all child references BEFORE deleting projects/{projectId}
  // so Firestore rules canUnlinkParentProject() can verify project ownership.
  // SavedFinding schema has no updatedAt field, so includeUpdatedAt must be false.
  await patchInBatches(convIds, (id) =>
    store.patchUnlink('conversations', id, true)
  );
  await patchInBatches(docIds, (id) =>
    store.patchUnlink('documents', id, true)
  );
  await patchInBatches(findingIds, (id) =>
    store.patchUnlink('savedFindings', id, false)
  );

  await store.deleteProject(projectId);

  return {
    deleted: true,
    id: projectId,
    unlinked: {
      conversations: convIds.length,
      documents: docIds.length,
      savedFindings: findingIds.length,
    },
  };
}

export function projectDocumentListItem<T extends Record<string, unknown>>(
  doc: T,
  options: { includeText?: boolean } = {}
): T {
  const isNote = doc.sourceType === 'note';
  if (isNote || options.includeText) {
    return doc;
  }
  const rest = { ...doc };
  delete rest.extractedText;
  return rest;
}

export function filterDocumentsForQuery<T extends Record<string, unknown>>(
  docs: T[],
  query: {
    projectId?: string;
    scope?: string;
    includeText?: boolean;
  }
): { documents: T[]; totalLibraryCount: number } {
  const totalLibraryCount = docs.filter((d) => isLibraryResource(d)).length;

  let filtered = [...docs];
  if (query.scope === 'library') {
    filtered = filtered.filter((d) => isLibraryResource(d));
  }
  if (query.projectId) {
    filtered = filtered.filter((d) => String(d.projectId || '') === query.projectId);
  }

  filtered.sort((a, b) =>
    String(b.updatedAt || b.createdAt || '').localeCompare(
      String(a.updatedAt || a.createdAt || '')
    )
  );

  return {
    documents: filtered.map((d) =>
      projectDocumentListItem(d, { includeText: query.includeText })
    ),
    totalLibraryCount,
  };
}

export function selectRecentChatHistory(
  messages: Array<Record<string, unknown>>,
  limit = 20
): Array<{ role: 'user' | 'assistant'; text: string }> {
  const sorted = [...messages].sort((a, b) =>
    String(a.createdAt || '').localeCompare(String(b.createdAt || ''))
  );
  return sorted.slice(-limit).map((m) => ({
    role: m.role === 'user' ? 'user' : 'assistant',
    text: String(m.text || ''),
  }));
}

export function extractConversationDocumentIds(
  messages: Array<Record<string, unknown>>,
  maxDocs = 3
): string[] {
  const sorted = [...messages].sort((a, b) =>
    String(a.createdAt || '').localeCompare(String(b.createdAt || ''))
  );
  const collected: string[] = [];
  const seen = new Set<string>();

  for (let i = sorted.length - 1; i >= 0; i--) {
    const rawIds = sorted[i]?.attachedDocumentIds;
    if (!Array.isArray(rawIds)) continue;
    for (const id of rawIds) {
      if (typeof id !== 'string' || !isValidId(id) || seen.has(id)) continue;
      seen.add(id);
      collected.push(id);
      if (collected.length >= maxDocs) {
        return collected.reverse();
      }
    }
  }
  return collected.reverse();
}

export function mergeThreadDocumentIds(
  explicitIds: string[],
  historyMessages: Array<Record<string, unknown>>,
  maxDocs = 3
): { effectiveIds: string[]; inheritedFromThread: boolean } {
  const validExplicit = explicitIds.filter((id) => isValidId(id)).slice(0, maxDocs);
  if (validExplicit.length > 0) {
    return {
      effectiveIds: validExplicit,
      inheritedFromThread: false,
    };
  }
  const inherited = extractConversationDocumentIds(historyMessages, maxDocs);
  return {
    effectiveIds: inherited,
    inheritedFromThread: inherited.length > 0,
  };
}
