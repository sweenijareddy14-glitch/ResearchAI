import React, { useMemo, useState } from 'react';
import type {
  ResearchConversation,
  ResearchDocument,
  ResearchProject,
  SavedFinding,
} from '../lib/api';
import { formatShortDate, getProjectMetrics } from '../lib/workspaceUtils';

interface ProjectsPageProps {
  ownerId: string;
  projects: ResearchProject[];
  conversations: ResearchConversation[];
  documents: ResearchDocument[];
  savedFindings: SavedFinding[];
  isLoading: boolean;
  loadError?: string | null;
  onRetry?: () => void;
  onCreateProject: (payload: {
    title: string;
    topic?: string;
    description?: string;
  }) => Promise<ResearchProject | null>;
  onUpdateProject: (
    projectId: string,
    updates: {
      title?: string;
      topic?: string;
      description?: string;
      status?: 'active' | 'archived';
    }
  ) => Promise<void>;
  onDeleteProject: (projectId: string) => Promise<void>;
  onOpenProject: (projectId: string) => void;
}

export function ProjectsPage({
  ownerId,
  projects,
  conversations,
  documents,
  savedFindings,
  isLoading,
  loadError,
  onRetry,
  onCreateProject,
  onUpdateProject,
  onDeleteProject,
  onOpenProject,
}: ProjectsPageProps) {
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'archived'>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [titleInput, setTitleInput] = useState('');
  const [topicInput, setTopicInput] = useState('');
  const [descInput, setDescInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editTopic, setEditTopic] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyProjectId, setBusyProjectId] = useState<string | null>(null);

  const enrichedProjects = useMemo(() => {
    return projects.map((project) => ({
      project,
      metrics: getProjectMetrics(project, ownerId, {
        conversations,
        documents,
        savedFindings,
      }),
    }));
  }, [projects, ownerId, conversations, documents, savedFindings]);

  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return enrichedProjects
      .filter(({ project }) => {
        if (statusFilter !== 'all' && project.status !== statusFilter) return false;
        if (!q) return true;
        return (
          project.title.toLowerCase().includes(q) ||
          (project.topic || '').toLowerCase().includes(q) ||
          (project.description || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) =>
        b.metrics.lastUpdatedAt.localeCompare(a.metrics.lastUpdatedAt)
      );
  }, [enrichedProjects, statusFilter, searchTerm]);

  const activeCount = projects.filter((p) => p.status === 'active').length;
  const archivedCount = projects.filter((p) => p.status === 'archived').length;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!titleInput.trim() || submitting) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const created = await onCreateProject({
        title: titleInput.trim(),
        topic: topicInput.trim() || undefined,
        description: descInput.trim() || undefined,
      });
      if (created) {
        setTitleInput('');
        setTopicInput('');
        setDescInput('');
        setShowCreateForm(false);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to create project.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveEdit = async (projectId: string) => {
    if (!editTitle.trim()) return;
    setBusyProjectId(projectId);
    setErrorMsg(null);
    try {
      await onUpdateProject(projectId, {
        title: editTitle.trim(),
        topic: editTopic.trim(),
      });
      setEditingId(null);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to rename project.'
      );
    } finally {
      setBusyProjectId(null);
    }
  };

  const handleToggleArchive = async (project: ResearchProject) => {
    setBusyProjectId(project.id);
    setErrorMsg(null);
    try {
      await onUpdateProject(project.id, {
        status: project.status === 'archived' ? 'active' : 'archived',
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to update project status.'
      );
    } finally {
      setBusyProjectId(null);
    }
  };

  const handleDelete = async (projectId: string) => {
    setBusyProjectId(projectId);
    setErrorMsg(null);
    try {
      await onDeleteProject(projectId);
      setConfirmDeleteId(null);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to delete project.'
      );
    } finally {
      setBusyProjectId(null);
    }
  };

  return (
    <section className="page-container" aria-label="Research Projects">
      <div className="page-header-row">
        <div>
          <h1 className="page-title">Research Projects</h1>
          <p className="page-subtitle">
            Organize isolated workspaces for conversations, sources, notes, and saved findings.
          </p>
        </div>
        <button
          type="button"
          className="primary-btn"
          onClick={() => setShowCreateForm((v) => !v)}
        >
          {showCreateForm ? 'Cancel' : '+ New Project'}
        </button>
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

      {showCreateForm && (
        <form className="panel-card page-form-card" onSubmit={(e) => void handleCreate(e)}>
          <div className="panel-title">Create Research Project</div>
          <div className="form-grid-2">
            <label className="field-group">
              <span className="field-label">Project Title</span>
              <input
                type="text"
                className="surface-input"
                placeholder="e.g., Clinical AI Evaluation"
                value={titleInput}
                onChange={(e) => setTitleInput(e.target.value)}
                required
                maxLength={160}
              />
            </label>
            <label className="field-group">
              <span className="field-label">Research Topic</span>
              <input
                type="text"
                className="surface-input"
                placeholder="e.g., Healthcare LLMs, Benchmark Design"
                value={topicInput}
                onChange={(e) => setTopicInput(e.target.value)}
                maxLength={100}
              />
            </label>
          </div>
          <label className="field-group">
            <span className="field-label">Objective / Description (optional)</span>
            <textarea
              className="surface-textarea"
              rows={2}
              placeholder="Outline key questions, methodology, or scope for this project..."
              value={descInput}
              onChange={(e) => setDescInput(e.target.value)}
              maxLength={1000}
            />
          </label>
          <div className="form-actions-end">
            <button
              type="button"
              className="secondary-btn"
              onClick={() => setShowCreateForm(false)}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="primary-btn"
              disabled={submitting || !titleInput.trim()}
            >
              {submitting ? 'Creating...' : 'Create Project'}
            </button>
          </div>
        </form>
      )}

      <div className="toolbar-row">
        <div className="segmented-toggle" role="tablist" aria-label="Filter projects by status">
          <button
            type="button"
            className={`seg-btn ${statusFilter === 'all' ? 'is-active' : ''}`}
            onClick={() => setStatusFilter('all')}
          >
            All ({projects.length})
          </button>
          <button
            type="button"
            className={`seg-btn ${statusFilter === 'active' ? 'is-active' : ''}`}
            onClick={() => setStatusFilter('active')}
          >
            Active ({activeCount})
          </button>
          <button
            type="button"
            className={`seg-btn ${statusFilter === 'archived' ? 'is-active' : ''}`}
            onClick={() => setStatusFilter('archived')}
          >
            Archived ({archivedCount})
          </button>
        </div>

        <input
          type="search"
          className="surface-input toolbar-search"
          placeholder="Filter projects by title or topic..."
          aria-label="Filter projects"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
        />
      </div>

      {isLoading ? (
        <div className="projects-grid">
          {[1, 2, 3].map((n) => (
            <div key={n} className="panel-card skeleton-card" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        projects.length === 0 && loadError ? (
          <div className="panel-card empty-state-card">
            <div className="empty-state-title">Unable to load research projects</div>
            <p className="empty-state-sub">{loadError}</p>
            {onRetry && (
              <button type="button" className="primary-btn" onClick={onRetry}>
                Retry Loading Projects
              </button>
            )}
          </div>
        ) : (
          <div className="panel-card empty-state-card">
            <div className="empty-state-title">
              {projects.length === 0
                ? 'No research projects yet'
                : 'No projects match your current filter'}
            </div>
            <p className="empty-state-sub">
              {projects.length === 0
                ? 'Create a dedicated research project to keep conversations, sources, notes, and saved findings strictly organized.'
                : 'Try clearing your search query or switching between active and archived tabs.'}
            </p>
            {projects.length === 0 && (
              <button
                type="button"
                className="primary-btn"
                onClick={() => setShowCreateForm(true)}
              >
                Create First Project
              </button>
            )}
          </div>
        )
      ) : (
        <div className="projects-grid">
          {filtered.map(({ project, metrics }) => {
            const isEditing = editingId === project.id;
            const isBusy = busyProjectId === project.id;
            const isConfirmingDelete = confirmDeleteId === project.id;

            return (
              <article key={project.id} className="panel-card project-card">
                {isEditing ? (
                  <div className="project-edit-stack">
                    <input
                      type="text"
                      className="surface-input"
                      aria-label="Edit project title"
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      maxLength={160}
                    />
                    <input
                      type="text"
                      className="surface-input"
                      aria-label="Edit project topic"
                      placeholder="Research topic"
                      value={editTopic}
                      onChange={(e) => setEditTopic(e.target.value)}
                      maxLength={100}
                    />
                    <div className="form-actions-end">
                      <button
                        type="button"
                        className="secondary-btn"
                        onClick={() => setEditingId(null)}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        className="primary-btn"
                        disabled={isBusy || !editTitle.trim()}
                        onClick={() => void handleSaveEdit(project.id)}
                      >
                        Save
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="project-card-head">
                      <div className="project-card-titles">
                        <button
                          type="button"
                          className="project-title-btn"
                          onClick={() => onOpenProject(project.id)}
                        >
                          {project.title}
                        </button>
                        <div className="project-topic-line">
                          {project.topic || 'General Research'}
                        </div>
                      </div>
                      <span
                        className={`status-tag ${
                          project.status === 'archived' ? 'is-archived' : 'is-active'
                        }`}
                      >
                        {project.status}
                      </span>
                    </div>

                    {project.description && (
                      <p className="project-desc">{project.description}</p>
                    )}

                    <div className="project-stats-row">
                      <span>{metrics.conversationsCount} chats</span>
                      <span>{metrics.resourcesCount} sources</span>
                      <span>{metrics.notesCount} notes</span>
                      <span>{metrics.findingsCount} findings</span>
                    </div>

                    <div className="project-card-footer">
                      <span className="tabular-meta">
                        Updated {formatShortDate(metrics.lastUpdatedAt)}
                      </span>

                      <div className="project-actions">
                        <button
                          type="button"
                          className="secondary-btn is-compact"
                          onClick={() => onOpenProject(project.id)}
                        >
                          Open
                        </button>
                        <button
                          type="button"
                          className="ghost-btn is-compact"
                          disabled={isBusy}
                          onClick={() => {
                            setEditingId(project.id);
                            setEditTitle(project.title);
                            setEditTopic(project.topic || '');
                            setConfirmDeleteId(null);
                          }}
                        >
                          Rename
                        </button>
                        <button
                          type="button"
                          className="ghost-btn is-compact"
                          disabled={isBusy}
                          onClick={() => void handleToggleArchive(project)}
                        >
                          {project.status === 'archived' ? 'Unarchive' : 'Archive'}
                        </button>
                        {isConfirmingDelete ? (
                          <button
                            type="button"
                            className="danger-btn is-compact"
                            disabled={isBusy}
                            onClick={() => void handleDelete(project.id)}
                          >
                            Confirm Delete
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="ghost-btn is-danger is-compact"
                            disabled={isBusy}
                            onClick={() => setConfirmDeleteId(project.id)}
                          >
                            Delete
                          </button>
                        )}
                      </div>
                    </div>
                  </>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
