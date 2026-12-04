import React, { useMemo, useState } from 'react';
import type { ResearchProject, SavedFinding } from '../lib/api';
import { formatShortDate } from '../lib/workspaceUtils';

interface SavedFindingsPageProps {
  findings: SavedFinding[];
  projects: ResearchProject[];
  isLoading: boolean;
  loadError?: string | null;
  onRetry?: () => void;
  onOpenConversation: (conversationId: string) => Promise<void>;
  onOpenProject: (projectId: string) => void;
  onExploreInChat: (finding: SavedFinding) => Promise<void>;
  onDeleteFinding: (findingId: string) => Promise<void>;
}

export function SavedFindingsPage({
  findings,
  projects,
  isLoading,
  loadError,
  onRetry,
  onOpenConversation,
  onOpenProject,
  onExploreInChat,
  onDeleteFinding,
}: SavedFindingsPageProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [kindFilter, setKindFilter] = useState<'all' | 'finding' | 'bookmark' | 'citation'>('all');
  const [projectFilter, setProjectFilter] = useState<string>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const projectMap = useMemo(() => {
    const map = new Map<string, string>();
    projects.forEach((p) => map.set(p.id, p.title));
    return map;
  }, [projects]);

  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return findings.filter((f) => {
      if (kindFilter !== 'all' && f.kind !== kindFilter) return false;
      if (projectFilter === 'unassigned' && f.projectId) return false;
      if (
        projectFilter !== 'all' &&
        projectFilter !== 'unassigned' &&
        f.projectId !== projectFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        f.title.toLowerCase().includes(q) ||
        f.excerpt.toLowerCase().includes(q) ||
        (f.sourceLabel || '').toLowerCase().includes(q)
      );
    });
  }, [findings, kindFilter, projectFilter, searchTerm]);

  const handleRemove = async (id: string) => {
    setBusyId(id);
    setErrorMsg(null);
    try {
      await onDeleteFinding(id);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to remove saved finding.'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleOpenConv = async (findingId: string, conversationId: string) => {
    setErrorMsg(null);
    setOpeningId(findingId);
    try {
      await onOpenConversation(conversationId);
    } catch (err) {
      const raw = err instanceof Error ? err.message : '';
      const friendly =
        raw.includes('deleted') || raw.includes('not found') || raw.includes('no longer available')
          ? 'This conversation was deleted or is no longer available.'
          : raw || 'Original conversation could not be opened.';
      setErrorMsg(friendly);
    } finally {
      setOpeningId(null);
    }
  };

  return (
    <section className="page-container" aria-label="Saved Findings">
      <div className="page-header-row">
        <div>
          <h1 className="page-title">Saved Findings</h1>
          <p className="page-subtitle">
            All bookmarked AI insights, citations, and research takeaways across your workspace.
          </p>
        </div>
        <div className="tabular-meta">{findings.length} bookmarked</div>
      </div>

      {loadError && (
        <div className="inline-alert is-error inline-alert-row" role="alert">
          <span>{loadError}</span>
          {onRetry && (
            <button
              type="button"
              className="secondary-btn is-compact"
              onClick={onRetry}
            >
              Retry
            </button>
          )}
        </div>
      )}

      {errorMsg && <div className="inline-alert is-error">{errorMsg}</div>}

      <div className="toolbar-row">
        <div className="segmented-toggle" role="tablist" aria-label="Filter findings by type">
          {(['all', 'finding', 'bookmark', 'citation'] as const).map((k) => (
            <button
              key={k}
              type="button"
              className={`seg-btn ${kindFilter === k ? 'is-active' : ''}`}
              onClick={() => setKindFilter(k)}
            >
              {k === 'all' ? `All (${findings.length})` : `${k.charAt(0).toUpperCase()}${k.slice(1)}s`}
            </button>
          ))}
        </div>

        <div className="toolbar-filters-right">
          <select
            className="surface-select is-compact"
            aria-label="Filter by project"
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
          >
            <option value="all">All Projects</option>
            <option value="unassigned">General Chat</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>

          <input
            type="search"
            className="surface-input toolbar-search"
            placeholder="Search saved findings..."
            aria-label="Search saved findings"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>
      </div>

      {isLoading ? (
        <div className="item-stack">
          {[1, 2].map((n) => (
            <div key={n} className="panel-card skeleton-card" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        findings.length === 0 && loadError ? (
          <div className="panel-card empty-state-card">
            <div className="empty-state-title">Unable to load Saved Findings</div>
            <p className="empty-state-sub">{loadError}</p>
            {onRetry && (
              <button type="button" className="primary-btn" onClick={onRetry}>
                Retry Loading Findings
              </button>
            )}
          </div>
        ) : (
          <div className="panel-card empty-state-card">
            <div className="empty-state-title">
              {findings.length === 0
                ? 'No saved findings yet'
                : 'No saved findings match your filter'}
            </div>
            <p className="empty-state-sub">
              {findings.length === 0
                ? 'Click "Save Finding" under any Research AI response to bookmark key insights here.'
                : 'Try adjusting your search query, finding type, or project filter.'}
            </p>
          </div>
        )
      ) : (
        <div className="item-stack">
          {filtered.map((finding) => {
            const isExpanded = expandedId === finding.id;
            const longExcerpt = finding.excerpt.length > 260;
            const displayedExcerpt =
              !longExcerpt || isExpanded
                ? finding.excerpt
                : `${finding.excerpt.slice(0, 260)}...`;
            const projectName = finding.projectId
              ? projectMap.get(finding.projectId)
              : undefined;

            return (
              <article key={finding.id} className="panel-card">
                <div className="panel-title-row">
                  <span className="panel-title">{finding.title}</span>
                  <span className="status-tag">{finding.kind}</span>
                </div>

                <p className="body-copy pre-wrap">{displayedExcerpt}</p>

                {longExcerpt && (
                  <div>
                    <button
                      type="button"
                      className="ghost-btn is-compact"
                      onClick={() =>
                        setExpandedId(isExpanded ? null : finding.id)
                      }
                    >
                      {isExpanded ? 'Show Less' : 'Read Full Finding'}
                    </button>
                  </div>
                )}

                <div className="project-card-footer">
                  <span className="tabular-meta">
                    {finding.sourceLabel || 'Research AI Chat'}
                    {projectName ? ` · Project: ${projectName}` : ''} ·{' '}
                    {formatShortDate(finding.createdAt)}
                  </span>

                  <div className="row-actions">
                    {finding.conversationId ? (
                      <button
                        type="button"
                        className="secondary-btn is-compact"
                        disabled={openingId === finding.id}
                        onClick={() =>
                          void handleOpenConv(finding.id, finding.conversationId!)
                        }
                      >
                        {openingId === finding.id ? 'Opening...' : 'Open Conversation'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="secondary-btn is-compact"
                        onClick={() => void onExploreInChat(finding)}
                      >
                        Explore in Chat
                      </button>
                    )}
                    {finding.projectId && projectName && (
                      <button
                        type="button"
                        className="ghost-btn is-compact"
                        onClick={() => onOpenProject(finding.projectId!)}
                      >
                        Open Project
                      </button>
                    )}
                    <button
                      type="button"
                      className="ghost-btn is-danger is-compact"
                      disabled={busyId === finding.id}
                      onClick={() => void handleRemove(finding.id)}
                    >
                      {busyId === finding.id ? 'Removing...' : 'Remove Bookmark'}
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
