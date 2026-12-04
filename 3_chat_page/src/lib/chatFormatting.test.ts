import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildResponseMarkdownFilename,
  copyTextToClipboard,
  formatAssistantExportMarkdown,
  resolveMessageSources,
} from './chatFormatting.ts';

test('buildResponseMarkdownFilename creates clean date-stamped markdown filenames', () => {
  const date = new Date('2026-12-03T12:00:00Z');
  assert.equal(
    buildResponseMarkdownFilename('Attention Is All You Need — Deep Analysis!', date),
    'attention-is-all-you-need-deep-analysis-2026-12-03.md'
  );
  assert.equal(
    buildResponseMarkdownFilename('   ', date),
    'research-response-2026-12-03.md'
  );
});

test('resolveMessageSources resolves unique titles from metadata or lookup map', () => {
  const fromMeta = resolveMessageSources(
    {
      role: 'assistant',
      text: 'Analysis',
      attachedDocumentsMeta: [{ id: 'd1', title: 'Paper A.pdf', truncated: true }],
    },
    {}
  );
  assert.equal(fromMeta.length, 1);
  assert.equal(fromMeta[0].truncated, true);

  const fromLookup = resolveMessageSources(
    {
      role: 'assistant',
      text: 'Follow-up',
      attachedDocumentIds: ['d1', 'd1', 'd_missing'],
    },
    {
      d1: { id: 'd1', title: 'Paper A', truncated: false },
    }
  );
  assert.deepEqual(fromLookup, [{ id: 'd1', title: 'Paper A', truncated: false }]);
});

test('formatAssistantExportMarkdown renders clean exportable markdown with sources and metrics table', () => {
  const md = formatAssistantExportMarkdown({
    threadTitle: 'Transformer Architecture Review',
    msg: {
      role: 'assistant',
      text: '## Overview\n\nSelf-attention replaces recurrence.',
      metrics: [{ label: 'BLEU Score', val: '28.4', delta: 'WMT14 EN-DE' }],
    },
    sources: [{ id: 'd1', title: 'Vaswani et al. 2017', truncated: false }],
  });

  assert.equal(md.includes('# Transformer Architecture Review'), true);
  assert.equal(md.includes('**Grounded Sources:** Vaswani et al. 2017'), true);
  assert.equal(md.includes('## Overview'), true);
  assert.equal(md.includes('| BLEU Score | 28.4 | WMT14 EN-DE |'), true);
});

test('copyTextToClipboard safely handles empty input and missing browser globals', async () => {
  assert.equal(await copyTextToClipboard(''), false);
  assert.equal(await copyTextToClipboard('sample finding'), false);
});
