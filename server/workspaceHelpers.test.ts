import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOwnerStructuredQuery,
  isMissingIndexError,
  sortAndFilterOwnerRecords,
} from './firestoreRest.js';
import {
  HttpStatusError,
  extractConversationDocumentIds,
  filterDocumentsForQuery,
  mergeThreadDocumentIds,
  projectDocumentListItem,
  selectRecentChatHistory,
  unlinkAndDeleteProject,
} from './workspaceHelpers.js';

test('unlinkAndDeleteProject unlinks conversations, documents (incl notes), and savedFindings before deleting project and preserves all content', async () => {
  const operations: string[] = [];
  const patchedRecords: Array<{
    collection: string;
    id: string;
    includeUpdatedAt: boolean;
  }> = [];

  const conversationsDb: Record<string, Record<string, unknown>> = {
    conv_1: { id: 'conv_1', ownerId: 'u1', projectId: 'proj_target', title: 'Alpha' },
    conv_2: { id: 'conv_2', ownerId: 'u1', projectId: 'proj_other', title: 'Beta' },
    conv_3: { id: 'conv_3', ownerId: 'u1', title: 'General' },
  };
  const documentsDb: Record<string, Record<string, unknown>> = {
    doc_1: { id: 'doc_1', ownerId: 'u1', projectId: 'proj_target', sourceType: 'upload' },
    note_1: { id: 'note_1', ownerId: 'u1', projectId: 'proj_target', sourceType: 'note', extractedText: 'My memo' },
    doc_2: { id: 'doc_2', ownerId: 'u1', projectId: 'proj_other', sourceType: 'url' },
  };
  const findingsDb: Record<string, Record<string, unknown>> = {
    find_1: { id: 'find_1', ownerId: 'u1', projectId: 'proj_target', title: 'Result' },
    find_2: { id: 'find_2', ownerId: 'u1', projectId: 'proj_other', title: 'Other' },
  };

  const result = await unlinkAndDeleteProject({
    projectId: 'proj_target',
    ownerUid: 'u1',
    store: {
      async getProject(id) {
        return id === 'proj_target' ? { id: 'proj_target', ownerId: 'u1' } : null;
      },
      async listOwnerItems(collection, projectId) {
        const map =
          collection === 'conversations'
            ? conversationsDb
            : collection === 'documents'
              ? documentsDb
              : findingsDb;
        return Object.values(map).filter((r) => r.projectId === projectId);
      },
      async patchUnlink(collection, id, includeUpdatedAt) {
        operations.push(`unlink:${collection}:${id}`);
        patchedRecords.push({ collection, id, includeUpdatedAt });
        const map =
          collection === 'conversations'
            ? conversationsDb
            : collection === 'documents'
              ? documentsDb
              : findingsDb;
        map[id].projectId = '';
      },
      async deleteProject(id) {
        operations.push(`delete:projects:${id}`);
      },
    },
  });

  assert.deepEqual(result, {
    deleted: true,
    id: 'proj_target',
    unlinked: {
      conversations: 1,
      documents: 2,
      savedFindings: 1,
    },
  });

  // Delete MUST occur strictly after every unlink operation
  const deleteIdx = operations.indexOf('delete:projects:proj_target');
  assert.equal(deleteIdx, operations.length - 1);
  assert.equal(deleteIdx, 4);

  // SavedFinding MUST pass includeUpdatedAt = false, while conversations & documents pass true
  const convPatch = patchedRecords.find((p) => p.collection === 'conversations');
  const docPatch = patchedRecords.find((p) => p.id === 'doc_1');
  const notePatch = patchedRecords.find((p) => p.id === 'note_1');
  const findPatch = patchedRecords.find((p) => p.collection === 'savedFindings');
  assert.equal(convPatch?.includeUpdatedAt, true);
  assert.equal(docPatch?.includeUpdatedAt, true);
  assert.equal(notePatch?.includeUpdatedAt, true);
  assert.equal(findPatch?.includeUpdatedAt, false);

  // Content preserved & unrelated projects untouched
  assert.equal(conversationsDb.conv_1.projectId, '');
  assert.equal(conversationsDb.conv_1.title, 'Alpha');
  assert.equal(conversationsDb.conv_2.projectId, 'proj_other');
  assert.equal(documentsDb.doc_1.projectId, '');
  assert.equal(documentsDb.note_1.projectId, '');
  assert.equal(documentsDb.note_1.extractedText, 'My memo');
  assert.equal(documentsDb.doc_2.projectId, 'proj_other');
  assert.equal(findingsDb.find_1.projectId, '');
  assert.equal(findingsDb.find_2.projectId, 'proj_other');
});

test('unlinkAndDeleteProject rejects non-owner with 403 and aborts project deletion if child unlink fails', async () => {
  await assert.rejects(
    () =>
      unlinkAndDeleteProject({
        projectId: 'proj_b',
        ownerUid: 'user_a',
        store: {
          async getProject() {
            return { id: 'proj_b', ownerId: 'user_b' };
          },
          async listOwnerItems() {
            return [];
          },
          async patchUnlink() {},
          async deleteProject() {
            throw new Error('should not delete');
          },
        },
      }),
    (err: unknown) => err instanceof HttpStatusError && err.status === 403
  );

  let projectDeleted = false;
  await assert.rejects(
    () =>
      unlinkAndDeleteProject({
        projectId: 'proj_a',
        ownerUid: 'user_a',
        store: {
          async getProject() {
            return { id: 'proj_a', ownerId: 'user_a' };
          },
          async listOwnerItems(collection) {
            return collection === 'conversations'
              ? [{ id: 'conv_1', ownerId: 'user_a', projectId: 'proj_a' }]
              : [];
          },
          async patchUnlink() {
            throw new Error('PERMISSION_DENIED');
          },
          async deleteProject() {
            projectDeleted = true;
          },
        },
      }),
    /PERMISSION_DENIED/
  );
  assert.equal(projectDeleted, false);
});

test('filterDocumentsForQuery strips extractedText from non-note items while keeping note bodies and accurate library counts', () => {
  const docs = [
    {
      id: 'doc_pdf',
      sourceType: 'upload',
      projectId: 'p1',
      title: 'Paper.pdf',
      extractedText: '48k extracted text body...',
      updatedAt: '2026-11-26T10:00:00Z',
    },
    {
      id: 'note_1',
      sourceType: 'note',
      projectId: 'p1',
      title: 'Hypothesis Memo',
      extractedText: 'Keep note text visible in workspace list',
      updatedAt: '2026-11-27T10:00:00Z',
    },
    {
      id: 'doc_url',
      sourceType: 'url',
      projectId: 'p2',
      title: 'Arxiv Ref',
      extractedText: 'cached snippet',
      updatedAt: '2026-11-25T10:00:00Z',
    },
  ];

  const all = filterDocumentsForQuery(docs, {});
  assert.equal(all.totalLibraryCount, 2);
  assert.equal(all.documents.length, 3);
  assert.equal(all.documents[0].id, 'note_1');
  assert.equal(all.documents[0].extractedText, 'Keep note text visible in workspace list');
  assert.equal('extractedText' in all.documents[1], false);

  const libraryOnly = filterDocumentsForQuery(docs, { scope: 'library' });
  assert.equal(libraryOnly.totalLibraryCount, 2);
  assert.deepEqual(
    libraryOnly.documents.map((d) => d.id),
    ['doc_pdf', 'doc_url']
  );

  const p1Only = filterDocumentsForQuery(docs, { projectId: 'p1' });
  assert.deepEqual(
    p1Only.documents.map((d) => d.id),
    ['note_1', 'doc_pdf']
  );

  const fullOptIn = projectDocumentListItem(docs[0], { includeText: true });
  assert.equal(fullOptIn.extractedText, '48k extracted text body...');
});

test('selectRecentChatHistory keeps the latest N messages in chronological order', () => {
  const messages = Array.from({ length: 30 }, (_, i) => ({
    id: `m_${i}`,
    role: i % 2 === 0 ? 'user' : 'assistant',
    text: `Message ${i}`,
    createdAt: `2026-11-27T10:${String(i).padStart(2, '0')}:00Z`,
  })).reverse();

  const history = selectRecentChatHistory(messages, 20);
  assert.equal(history.length, 20);
  assert.equal(history[0].text, 'Message 10');
  assert.equal(history[19].text, 'Message 29');
});

test('buildOwnerStructuredQuery and fallback sort/filter work reliably', () => {
  const query = buildOwnerStructuredQuery('conversations', 'u1', {
    limit: 500,
    extraFilters: [{ field: 'projectId', value: 'proj_1' }],
    orderBy: { field: 'updatedAt', direction: 'DESCENDING' },
  });
  assert.equal(query.limit, 500);
  assert.ok('compositeFilter' in (query.where as Record<string, unknown>));

  assert.equal(
    isMissingIndexError(new Error('FAILED_PRECONDITION: The query requires an index.')),
    true
  );
  assert.equal(isMissingIndexError(new Error('PERMISSION_DENIED')), false);

  const sorted = sortAndFilterOwnerRecords(
    [
      { id: '1', projectId: 'p1', updatedAt: '2026-11-25T00:00:00Z' },
      { id: '2', projectId: 'p2', updatedAt: '2026-11-27T00:00:00Z' },
      { id: '3', projectId: 'p1', updatedAt: '2026-11-26T00:00:00Z' },
    ],
    {
      extraFilters: [{ field: 'projectId', value: 'p1' }],
      orderBy: { field: 'updatedAt', direction: 'DESCENDING' },
    }
  );
  assert.deepEqual(
    sorted.map((r) => r.id),
    ['3', '1']
  );
});

test('extractConversationDocumentIds and mergeThreadDocumentIds keep follow-up questions grounded in prior attached documents', () => {
  const history = [
    {
      id: 'm1',
      role: 'user',
      attachedDocumentIds: ['doc_paper_1'],
      createdAt: '2026-12-01T10:00:00Z',
    },
    {
      id: 'm2',
      role: 'assistant',
      attachedDocumentIds: ['doc_paper_1'],
      createdAt: '2026-12-01T10:00:05Z',
    },
    {
      id: 'm3',
      role: 'user',
      attachedDocumentIds: ['doc_paper_2'],
      createdAt: '2026-12-01T10:05:00Z',
    },
  ];

  assert.deepEqual(extractConversationDocumentIds(history, 3), [
    'doc_paper_1',
    'doc_paper_2',
  ]);

  const inherited = mergeThreadDocumentIds([], history, 3);
  assert.deepEqual(inherited, {
    effectiveIds: ['doc_paper_1', 'doc_paper_2'],
    inheritedFromThread: true,
  });

  const explicit = mergeThreadDocumentIds(['doc_new_9'], history, 3);
  assert.deepEqual(explicit, {
    effectiveIds: ['doc_new_9'],
    inheritedFromThread: false,
  });
});
