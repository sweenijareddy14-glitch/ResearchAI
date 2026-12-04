import type { AttachedDocumentMeta, ChatMessage } from './api';

export function buildResponseMarkdownFilename(
  title: string,
  date: Date = new Date()
): string {
  const baseSlug = (title || 'research-response')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${baseSlug || 'research-response'}-${yyyy}-${mm}-${dd}.md`;
}

export function resolveMessageSources(
  msg: ChatMessage,
  docLookup: Record<string, AttachedDocumentMeta>
): AttachedDocumentMeta[] {
  if (msg.attachedDocumentsMeta && msg.attachedDocumentsMeta.length > 0) {
    return msg.attachedDocumentsMeta;
  }
  if (!msg.attachedDocumentIds || msg.attachedDocumentIds.length === 0) {
    return [];
  }
  const seen = new Set<string>();
  const resolved: AttachedDocumentMeta[] = [];
  for (const id of msg.attachedDocumentIds) {
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const hit = docLookup[id];
    if (hit) {
      resolved.push(hit);
    }
  }
  return resolved;
}

export function formatAssistantExportMarkdown(params: {
  threadTitle: string;
  msg: ChatMessage;
  sources?: AttachedDocumentMeta[];
}): string {
  const lines: string[] = [
    `# ${params.threadTitle.trim() || 'Research AI Response'}`,
    '',
  ];

  if (params.sources && params.sources.length > 0) {
    lines.push(
      `**Grounded Sources:** ${params.sources
        .map((s) => (s.truncated ? `${s.title} (excerpt)` : s.title))
        .join(', ')}`,
      ''
    );
  }

  lines.push((params.msg?.text || '').trim());

  if (params.msg.metrics && params.msg.metrics.length > 0) {
    lines.push(
      '',
      '---',
      '',
      '## Key Indicators',
      '',
      '| Metric | Value | Context |',
      '| --- | --- | --- |'
    );
    for (const m of params.msg.metrics) {
      const safeLabel = String(m.label || '').replace(/\|/g, '\\|');
      const safeVal = String(m.val || '').replace(/\|/g, '\\|');
      const safeDelta = String(m.delta || '').replace(/\|/g, '\\|');
      lines.push(`| ${safeLabel} | ${safeVal} | ${safeDelta} |`);
    }
  }

  lines.push('');
  return lines.join('\n');
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallback for restricted iframe/headless contexts
    }
  }
  if (typeof document !== 'undefined' && document.body) {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.className = 'clipboard-fallback-buffer';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    try {
      return Boolean(document.execCommand('copy'));
    } catch {
      return false;
    } finally {
      textarea.remove();
    }
  }
  return false;
}
