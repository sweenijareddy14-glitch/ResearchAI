import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildChatRoutePath,
  COMPOSER_MAX_HEIGHT_PX,
  COMPOSER_MIN_HEIGHT_PX,
  computeComposerTextareaHeight,
  computeOverviewSummary,
  detectDuplicateLibraryResource,
  filterProjectScopedData,
  getCollectionErrorSummary,
  getLibraryQuota,
  getProjectMetrics,
  isDistractionFreeChatView,
  parseChatRoute,
  unlinkProjectFromRecords,
} from './workspaceUtils';

test('parseChatRoute and buildChatRoutePath round-trip active workspace pages and safely fallback /chat/account', () => {
  const routes = [
    { path: '/chat/', expected: { view: 'hero' } },
    { path: '/chat/overview', expected: { view: 'overview' } },
    { path: '/chat/projects', expected: { view: 'projects' } },
    {
      path: '/chat/projects/proj_alpha-1',
      expected: { view: 'project-workspace', projectId: 'proj_alpha-1' },
    },
    { path: '/chat/library', expected: { view: 'library' } },
    { path: '/chat/saved', expected: { view: 'saved' } },
    { path: '/chat/settings', expected: { view: 'settings' } },
    {
      path: '/chat/session/conv_123',
      expected: { view: 'chat', conversationId: 'conv_123' },
    },
  ] as const;

  for (const r of routes) {
    const parsed = parseChatRoute(r.path);
    assert.deepEqual(parsed, r.expected);
    assert.equal(buildChatRoutePath(parsed), r.path);
  }

  assert.deepEqual(parseChatRoute('/chat/account'), { view: 'hero' });
});

test('filterProjectScopedData strictly isolates items by projectId and ownerId', () => {
  const owner = 'user_1';
  const result = filterProjectScopedData('proj_a', owner, {
    conversations: [
      { id: 'c1', ownerId: 'user_1', projectId: 'proj_a', title: 'A1', tone: 'Normal', thinkMode: 'Deep Think', messageCount: 2 },
      { id: 'c2', ownerId: 'user_1', projectId: 'proj_b', title: 'B1', tone: 'Normal', thinkMode: 'Deep Think', messageCount: 2 },
      { id: 'c3', ownerId: 'user_2', projectId: 'proj_a', title: 'Other owner', tone: 'Normal', thinkMode: 'Deep Think', messageCount: 2 },
    ],
    documents: [
      { id: 'd1', ownerId: 'user_1', projectId: 'proj_a', title: 'Paper', fileName: 'p.pdf', mimeType: 'application/pdf', sizeBytes: 100, sourceType: 'upload' },
      { id: 'd2', ownerId: 'user_1', projectId: 'proj_a', title: 'My Note', fileName: 'n', mimeType: 'text/plain', sizeBytes: 10, sourceType: 'note' },
      { id: 'd3', ownerId: 'user_1', projectId: 'proj_b', title: 'B Paper', fileName: 'b.pdf', mimeType: 'application/pdf', sizeBytes: 100, sourceType: 'upload' },
    ],
    savedFindings: [
      { id: 'f1', ownerId: 'user_1', projectId: 'proj_a', title: 'F1', excerpt: 'E1', kind: 'finding' },
      { id: 'f2', ownerId: 'user_1', projectId: 'proj_b', title: 'F2', excerpt: 'E2', kind: 'finding' },
    ],
  });

  assert.equal(result.conversations.length, 1);
  assert.equal(result.conversations[0].id, 'c1');
  assert.equal(result.resources.length, 1);
  assert.equal(result.resources[0].id, 'd1');
  assert.equal(result.notes.length, 1);
  assert.equal(result.notes[0].id, 'd2');
  assert.equal(result.findings.length, 1);
  assert.equal(result.findings[0].id, 'f1');
});

test('getProjectMetrics aggregates counts and latest timestamp accurately', () => {
  const metrics = getProjectMetrics(
    {
      id: 'proj_a',
      ownerId: 'user_1',
      title: 'Project A',
      status: 'active',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-02T00:00:00Z',
    },
    'user_1',
    {
      conversations: [
        { id: 'c1', ownerId: 'user_1', projectId: 'proj_a', title: 'C1', tone: 'Normal', thinkMode: 'Deep Think', messageCount: 2, updatedAt: '2026-02-10T12:00:00Z' },
      ],
      documents: [],
      savedFindings: [],
    }
  );
  assert.equal(metrics.conversationsCount, 1);
  assert.equal(metrics.resourcesCount, 0);
  assert.equal(metrics.lastUpdatedAt, '2026-02-10T12:00:00Z');
});

test('getLibraryQuota excludes notes and detectDuplicateLibraryResource catches duplicate URLs', () => {
  const docs = [
    { id: '1', ownerId: 'u1', title: 'URL 1', fileName: 'u1', mimeType: 'text/plain', sizeBytes: 10, sourceType: 'url' as const, sourceUrl: 'https://example.com/paper/' },
    { id: '2', ownerId: 'u1', title: 'Note 1', fileName: 'n1', mimeType: 'text/plain', sizeBytes: 10, sourceType: 'note' as const },
  ];
  const quota = getLibraryQuota(docs, 25);
  assert.equal(quota.used, 1);
  assert.equal(quota.remaining, 24);
  assert.equal(quota.isFull, false);

  assert.ok(
    detectDuplicateLibraryResource(docs, {
      title: 'Duplicate',
      sourceType: 'url',
      sourceUrl: 'https://EXAMPLE.com/paper',
    })
  );
});

test('computeOverviewSummary calculates allocation percentages and capacity summary accurately', () => {
  const populated = computeOverviewSummary({
    conversations: [
      { id: 'c1', ownerId: 'u1', title: 'T1', tone: 'Normal', thinkMode: 'Deep Think', messageCount: 4 },
      { id: 'c2', ownerId: 'u1', title: 'T2', tone: 'Normal', thinkMode: 'Deep Think', messageCount: 6 },
    ],
    projects: [
      { id: 'p1', ownerId: 'u1', title: 'P1', status: 'active' },
    ],
    documents: [
      { id: 'd1', ownerId: 'u1', title: 'Doc 1', fileName: 'd1.pdf', mimeType: 'application/pdf', sizeBytes: 100, sourceType: 'upload' },
      { id: 'd2', ownerId: 'u1', title: 'Note 1', fileName: 'n1', mimeType: 'text/plain', sizeBytes: 20, sourceType: 'note' },
    ],
    savedFindings: [
      { id: 'f1', ownerId: 'u1', title: 'F1', excerpt: 'Excerpt', kind: 'finding' },
    ],
    libraryLimit: 25,
    tone: 'Detailed',
    thinkMode: 'Deep Think',
  });

  assert.equal(populated.totalTrackedItems, 5);
  assert.equal(populated.totalMessages, 10);
  assert.equal(populated.libraryUsed, 1);
  assert.equal(populated.libraryPercent, 4);
  assert.deepEqual(
    populated.allocations.map((a) => [a.label, a.count, a.percent]),
    [
      ['Research Conversations', 2, 40],
      ['Library Materials', 1, 20],
      ['Research Projects', 1, 20],
      ['Saved Findings & Bookmarks', 1, 20],
    ]
  );
  assert.equal(populated.summaryRows[0].badge, '2 active');
  assert.equal(populated.summaryRows[1].badge, '4%');
  assert.equal(populated.summaryRows[2].sub, 'Tone: Detailed · Mode: Deep Think');

  const empty = computeOverviewSummary({
    conversations: [],
    projects: [],
    documents: [],
    savedFindings: [],
    libraryLimit: 25,
    tone: 'Normal',
    thinkMode: 'Deep Think',
  });
  assert.equal(empty.totalTrackedItems, 0);
  assert.equal(empty.libraryPercent, 0);
  assert.ok(empty.allocations.every((a) => a.percent === 0));
});

test('unlinkProjectFromRecords preserves all records and clears matching projectId', () => {
  const records = [
    { id: 'a', projectId: 'proj_del', title: 'Keep A' },
    { id: 'b', projectId: 'proj_keep', title: 'Keep B' },
    { id: 'c', title: 'Keep C' },
  ];

  const next = unlinkProjectFromRecords(records, 'proj_del');
  assert.equal(next.length, 3);
  assert.equal(next[0].projectId, '');
  assert.equal(next[0].title, 'Keep A');
  assert.equal(next[1].projectId, 'proj_keep');
  assert.equal(next[2].projectId, undefined);

  const unchanged = unlinkProjectFromRecords(records, 'proj_other');
  assert.equal(unchanged, records);
});

test('getCollectionErrorSummary deduplicates errors for requested keys', () => {
  const summary = getCollectionErrorSummary(
    {
      projects: 'Unable to load projects.',
      documents: 'Unable to load projects.',
      savedFindings: 'Failed to load saved findings.',
    },
    ['projects', 'documents', 'savedFindings']
  );
  assert.equal(summary, 'Unable to load projects. Failed to load saved findings.');
  assert.equal(
    getCollectionErrorSummary({ projects: 'Error' }, ['documents']),
    null
  );
});

test('computeComposerTextareaHeight expands up to max height, enables scroll past max, and shrinks cleanly', () => {
  assert.deepEqual(computeComposerTextareaHeight(18), {
    height: COMPOSER_MIN_HEIGHT_PX,
    shouldScroll: false,
  });
  assert.deepEqual(computeComposerTextareaHeight(84), {
    height: 84,
    shouldScroll: false,
  });
  assert.deepEqual(computeComposerTextareaHeight(COMPOSER_MAX_HEIGHT_PX), {
    height: COMPOSER_MAX_HEIGHT_PX,
    shouldScroll: false,
  });
  assert.deepEqual(computeComposerTextareaHeight(320), {
    height: COMPOSER_MAX_HEIGHT_PX,
    shouldScroll: true,
  });
  assert.deepEqual(computeComposerTextareaHeight(24), {
    height: COMPOSER_MIN_HEIGHT_PX,
    shouldScroll: false,
  });
});

test('isDistractionFreeChatView hides dashboard chrome only in individual chat view', () => {
  assert.equal(isDistractionFreeChatView('chat'), true);
  assert.equal(isDistractionFreeChatView('hero'), false);
  assert.equal(isDistractionFreeChatView('overview'), false);
  assert.equal(isDistractionFreeChatView('projects'), false);
  assert.equal(isDistractionFreeChatView('project-workspace'), false);
  assert.equal(isDistractionFreeChatView('library'), false);
  assert.equal(isDistractionFreeChatView('saved'), false);
  assert.equal(isDistractionFreeChatView('settings'), false);
});
