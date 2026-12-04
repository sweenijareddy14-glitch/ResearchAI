import React, { useMemo, useRef, useState } from 'react';
import {
  downloadOriginalDocument,
  type ResearchConversation,
  type ResearchDocument,
  type ResearchProject,
  type SavedFinding,
} from '../lib/api';
import {
  filterProjectScopedData,
  formatShortDate,
  getLibraryQuota,
  getLibraryResources,
} from '../lib/workspaceUtils';

type WorkspaceTab = 'overview' | 'conversations' | 'resources' | 'notes' | 'findings';

interface ProjectWorkspacePageProps {
  project: ResearchProject | undefined;
  ownerId: string;
  conversations: ResearchConversation[];
  documents: ResearchDocument[];
  savedFindings: SavedFinding[];
  libraryLimit: number;
  isLoading?: boolean;
  loadError?: string | null;
  onRetry?: () => void;
  storageProvisioned?: boolean;
  storageNote?: string;
  onInspectDocumentText?: (docId: string) => Promise<ResearchDocument>;
  onBackToProjects: () => void;
  onUpdateProject: (
    projectId: string,
    updates: {
      title?: string;
      topic?: string;
      description?: string;
      status?: 'active' | 'archived';
    }
  ) => Promise<void>;
  onStartProjectChat: (projectId: string, prompt: string) => Promise<void>;
  onOpenConversation: (conversationId: string) => Promise<void>;
  onDeleteConversation: (conversationId: string) => Promise<void>;
  onCreateResource: (payload: {
    title: string;
    sourceType: 'article' | 'url';
    sourceUrl?: string;
    summary?: string;
    projectId: string;
  }) => Promise<void>;
  onUploadProjectFile: (
    file: File,
    projectId: string
  ) => Promise<{
    document?: ResearchDocument;
    storageProvisioned?: boolean;
    storageNote?: string;
  } | void>;
  onAssignDocumentProject: (docId: string, projectId: string) => Promise<void>;
  onDeleteDocument: (docId: string) => Promise<void>;
  onCreateNote: (payload: {
    title: string;
    body: string;
    projectId: string;
  }) => Promise<void>;
  onUpdateNote: (
    docId: string,
    updates: { title: string; body: string }
  ) => Promise<void>;
  onCreateFinding: (payload: {
    title: string;
    excerpt: string;
    kind: 'finding' | 'bookmark' | 'citation';
    sourceLabel?: string;
    projectId: string;
  }) => Promise<void>;
  onDeleteFinding: (findingId: string) => Promise<void>;
}

export function ProjectWorkspacePage({
  project,
  ownerId,
  conversations,
  documents,
  savedFindings,
  libraryLimit,
  isLoading = false,
  loadError,
  onRetry,
  storageProvisioned,
  storageNote,
  onInspectDocumentText,
  onBackToProjects,
  onUpdateProject,
  onStartProjectChat,
  onOpenConversation,
  onDeleteConversation,
  onCreateResource,
  onUploadProjectFile,
  onAssignDocumentProject,
  onDeleteDocument,
  onCreateNote,
  onUpdateNote,
  onCreateFinding,
  onDeleteFinding,
}: ProjectWorkspacePageProps) {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('overview');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [expandedTextDocId, setExpandedTextDocId] = useState<string | null>(null);
  const [loadingTextDocId, setLoadingTextDocId] = useState<string | null>(null);
  const [loadedDocTexts, setLoadedDocTexts] = useState<Record<string, string>>({});
  const fileRef = useRef<HTMLInputElement | null>(null);

  // Project inline metadata edit
  const [editingMeta, setEditingMeta] = useState(false);
  const [metaTitle, setMetaTitle] = useState('');
  const [metaTopic, setMetaTopic] = useState('');
  const [metaDesc, setMetaDesc] = useState('');

  // Scoped Chat
  const [chatPrompt, setChatPrompt] = useState('');
  const [sendingChat, setSendingChat] = useState(false);

  // Scoped Resource
  const [resTitle, setResTitle] = useState('');
  const [resUrl, setResUrl] = useState('');
  const [resSummary, setResSummary] = useState('');
  const [linkDocId, setLinkDocId] = useState('');
  const [savingResource, setSavingResource] = useState(false);

  // Scoped Notes
  const [noteTitle, setNoteTitle] = useState('');
  const [noteBody, setNoteBody] = useState('');
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editNoteTitle, setEditNoteTitle] = useState('');
  const [editNoteBody, setEditNoteBody] = useState('');
  const [savingNote, setSavingNote] = useState(false);

  // Scoped Finding
  const [findingTitle, setFindingTitle] = useState('');
  const [findingExcerpt, setFindingExcerpt] = useState('');
  const [findingKind, setFindingKind] = useState<'finding' | 'bookmark' | 'citation'>('finding');
  const [savingFinding, setSavingFinding] = useState(false);

  const scoped = useMemo(() => {
    if (!project) {
      return { conversations: [], resources: [], notes: [], findings: [] };
    }
    return filterProjectScopedData(project.id, ownerId, {
      conversations,
      documents,
      savedFindings,
    });
  }, [project, ownerId, conversations, documents, savedFindings]);

  const unlinkedLibraryResources = useMemo(() => {
    if (!project) return [];
    return getLibraryResources(documents).filter(
      (d) => d.projectId !== project.id
    );
  }, [documents, project]);

  const quota = useMemo(
    () => getLibraryQuota(documents, libraryLimit),
    [documents, libraryLimit]
  );

  if (!project) {
    if (isLoading) {
      return (
        <section className="page-container" aria-label="Loading Project Workspace">
          <div className="item-stack">
            {[1, 2].map((n) => (
              <div key={n} className="panel-card skeleton-card" />
            ))}
          </div>
        </section>
      );
    }
    if (loadError) {
      return (
        <section className="page-container" aria-label="Project Load Error">
          <div className="panel-card empty-state-card">
            <div className="empty-state-title">Unable to load Project Workspace</div>
            <p className="empty-state-sub">{loadError}</p>
            <div className="row-actions">
              {onRetry && (
                <button type="button" className="primary-btn" onClick={onRetry}>
                  Retry
                </button>
              )}
              <button type="button" className="secondary-btn" onClick={onBackToProjects}>
                ← Back to Research Projects
              </button>
            </div>
          </div>
        </section>
      );
    }
    return (
      <section className="page-container" aria-label="Project Not Found">
        <div className="panel-card empty-state-card">
          <div className="empty-state-title">Project not found</div>
          <p className="empty-state-sub">
            This research project may have been deleted or is unavailable.
          </p>
          <button type="button" className="primary-btn" onClick={onBackToProjects}>
            ← Back to Research Projects
          </button>
        </div>
      </section>
    );
  }

  const handleOpenConv = async (conversationId: string) => {
    setFeedback(null);
    try {
      await onOpenConversation(conversationId);
    } catch (err) {
      const raw = err instanceof Error ? err.message : '';
      const friendly =
        raw.includes('deleted') || raw.includes('not found') || raw.includes('no longer available')
          ? 'This conversation was deleted or is no longer available.'
          : raw || 'Unable to open conversation.';
      setFeedback({ type: 'err', text: friendly });
    }
  };

  const handleToggleStatus = async () => {
    setFeedback(null);
    try {
      await onUpdateProject(project.id, {
        status: project.status === 'archived' ? 'active' : 'archived',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to update project status.',
      });
    }
  };

  const handleDeleteConv = async (conversationId: string) => {
    setFeedback(null);
    try {
      await onDeleteConversation(conversationId);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to delete conversation.',
      });
    }
  };

  const handleDeleteDoc = async (docId: string) => {
    setFeedback(null);
    try {
      await onDeleteDocument(docId);
      if (expandedTextDocId === docId) setExpandedTextDocId(null);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to remove resource.',
      });
    }
  };

  const handleToggleExtractedText = async (doc: ResearchDocument) => {
    if (expandedTextDocId === doc.id) {
      setExpandedTextDocId(null);
      return;
    }
    if (doc.extractedText || loadedDocTexts[doc.id] !== undefined) {
      setExpandedTextDocId(doc.id);
      return;
    }
    if (!onInspectDocumentText) return;
    setLoadingTextDocId(doc.id);
    setFeedback(null);
    try {
      const fullDoc = await onInspectDocumentText(doc.id);
      setLoadedDocTexts((prev) => ({
        ...prev,
        [doc.id]: fullDoc.extractedText || fullDoc.summary || 'No extracted text stored.',
      }));
      setExpandedTextDocId(doc.id);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to load extracted text.',
      });
    } finally {
      setLoadingTextDocId(null);
    }
  };

  const handleUnlinkDoc = async (docId: string) => {
    setFeedback(null);
    try {
      await onAssignDocumentProject(docId, '');
      setFeedback({ type: 'ok', text: 'Resource unlinked from project.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to unlink resource.',
      });
    }
  };

  const handleDeleteFindingItem = async (findingId: string) => {
    setFeedback(null);
    try {
      await onDeleteFinding(findingId);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to delete finding.',
      });
    }
  };

  const handleSaveMeta = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!metaTitle.trim()) return;
    try {
      await onUpdateProject(project.id, {
        title: metaTitle.trim(),
        topic: metaTopic.trim(),
        description: metaDesc.trim(),
      });
      setEditingMeta(false);
      setFeedback({ type: 'ok', text: 'Project details updated.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to update project.',
      });
    }
  };

  const handleStartChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatPrompt.trim() || sendingChat) return;
    setSendingChat(true);
    setFeedback(null);
    try {
      await onStartProjectChat(project.id, chatPrompt.trim());
      setChatPrompt('');
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to start project chat.',
      });
    } finally {
      setSendingChat(false);
    }
  };

  const handleAddResource = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resTitle.trim() || savingResource) return;
    setSavingResource(true);
    setFeedback(null);
    try {
      await onCreateResource({
        title: resTitle.trim(),
        sourceType: resUrl.trim() ? 'url' : 'article',
        sourceUrl: resUrl.trim() || undefined,
        summary: resSummary.trim() || undefined,
        projectId: project.id,
      });
      setResTitle('');
      setResUrl('');
      setResSummary('');
      setFeedback({ type: 'ok', text: 'Resource added to project.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to add resource.',
      });
    } finally {
      setSavingResource(false);
    }
  };

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFeedback(null);
    try {
      const res = await onUploadProjectFile(file, project.id);
      const storageMsg =
        res && res.storageProvisioned === false && res.storageNote
          ? ` ${res.storageNote}`
          : res && res.storageProvisioned
            ? ' Original file stored in Firebase Storage.'
            : '';
      setFeedback({
        type: 'ok',
        text: `Extracted & indexed "${file.name}" into this project.${storageMsg}`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Upload failed.',
      });
    }
  };

  const handleLinkExisting = async () => {
    if (!linkDocId) return;
    setFeedback(null);
    try {
      await onAssignDocumentProject(linkDocId, project.id);
      setLinkDocId('');
      setFeedback({ type: 'ok', text: 'Linked library resource to this project.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to link resource.',
      });
    }
  };

  const handleCreateNoteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteTitle.trim() || !noteBody.trim() || savingNote) return;
    setSavingNote(true);
    setFeedback(null);
    try {
      await onCreateNote({
        title: noteTitle.trim(),
        body: noteBody.trim(),
        projectId: project.id,
      });
      setNoteTitle('');
      setNoteBody('');
      setFeedback({ type: 'ok', text: 'Note saved to project.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to save note.',
      });
    } finally {
      setSavingNote(false);
    }
  };

  const handleSaveNoteEdit = async (docId: string) => {
    if (!editNoteTitle.trim() || !editNoteBody.trim()) return;
    setSavingNote(true);
    setFeedback(null);
    try {
      await onUpdateNote(docId, {
        title: editNoteTitle.trim(),
        body: editNoteBody.trim(),
      });
      setEditingNoteId(null);
      setFeedback({ type: 'ok', text: 'Note updated.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to update note.',
      });
    } finally {
      setSavingNote(false);
    }
  };

  const handleAddFinding = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!findingTitle.trim() || !findingExcerpt.trim() || savingFinding) return;
    setSavingFinding(true);
    setFeedback(null);
    try {
      await onCreateFinding({
        title: findingTitle.trim(),
        excerpt: findingExcerpt.trim(),
        kind: findingKind,
        sourceLabel: project.title,
        projectId: project.id,
      });
      setFindingTitle('');
      setFindingExcerpt('');
      setFeedback({ type: 'ok', text: 'Finding saved to project.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to save finding.',
      });
    } finally {
      setSavingFinding(false);
    }
  };

  return (
    <section className="page-container" aria-label={`Project Workspace: ${project.title}`}>
      <input
        ref={fileRef}
        type="file"
        accept=".txt,.md,.csv,.json,.pdf"
        style={{ display: 'none' }}
        onChange={(e) => void handleUploadFile(e)}
      />

      <div className="workspace-head-block">
        <button type="button" className="ghost-btn" onClick={onBackToProjects}>
          ← Back to Projects
        </button>

        <div className="page-header-row">
          <div>
            <div className="workspace-title-line">
              <h1 className="page-title">{project.title}</h1>
              <span
                className={`status-tag ${
                  project.status === 'archived' ? 'is-archived' : 'is-active'
                }`}
              >
                {project.status}
              </span>
            </div>
            <p className="page-subtitle">
              {project.topic || 'General Research'} · Updated{' '}
              {formatShortDate(project.updatedAt || project.createdAt)}
            </p>
          </div>

          <div className="row-actions">
            <button
              type="button"
              className="secondary-btn"
              onClick={() => {
                setMetaTitle(project.title);
                setMetaTopic(project.topic || '');
                setMetaDesc(project.description || '');
                setEditingMeta((v) => !v);
              }}
            >
              {editingMeta ? 'Close Editor' : 'Edit Details'}
            </button>
            <button
              type="button"
              className="secondary-btn"
              onClick={() => void handleToggleStatus()}
            >
              {project.status === 'archived' ? 'Unarchive' : 'Archive'}
            </button>
          </div>
        </div>
      </div>

      {editingMeta && (
        <form className="panel-card page-form-card" onSubmit={(e) => void handleSaveMeta(e)}>
          <div className="form-grid-2">
            <label className="field-group">
              <span className="field-label">Title</span>
              <input
                className="surface-input"
                value={metaTitle}
                onChange={(e) => setMetaTitle(e.target.value)}
                required
              />
            </label>
            <label className="field-group">
              <span className="field-label">Topic</span>
              <input
                className="surface-input"
                value={metaTopic}
                onChange={(e) => setMetaTopic(e.target.value)}
              />
            </label>
          </div>
          <label className="field-group">
            <span className="field-label">Description</span>
            <textarea
              className="surface-textarea"
              rows={2}
              value={metaDesc}
              onChange={(e) => setMetaDesc(e.target.value)}
            />
          </label>
          <div className="form-actions-end">
            <button type="submit" className="primary-btn">
              Save Project Details
            </button>
          </div>
        </form>
      )}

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

      {feedback && (
        <div className={`inline-alert ${feedback.type === 'err' ? 'is-error' : 'is-success'}`}>
          {feedback.text}
        </div>
      )}

      <div className="workspace-tabs-scroll">
        <div className="segmented-toggle" role="tablist" aria-label="Project sections">
          {(
            [
              { id: 'overview', label: 'Project Overview' },
              { id: 'conversations', label: `Conversations (${scoped.conversations.length})` },
              { id: 'resources', label: `Resources / Articles (${scoped.resources.length})` },
              { id: 'notes', label: `Notes (${scoped.notes.length})` },
              { id: 'findings', label: `Saved Findings (${scoped.findings.length})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              className={`seg-btn ${activeTab === tab.id ? 'is-active' : ''}`}
              onClick={() => setActiveTab(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {activeTab === 'overview' && (
        <div className="workspace-tab-body">
          <div className="overview-grid-top">
            <div className="kpi-card">
              <div className="kpi-label">Project Chats</div>
              <div className="kpi-value">{scoped.conversations.length}</div>
              <div className="kpi-sub">Scoped threads</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">Resources & Articles</div>
              <div className="kpi-value">{scoped.resources.length}</div>
              <div className="kpi-sub">Attached materials</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">Research Notes</div>
              <div className="kpi-value">{scoped.notes.length}</div>
              <div className="kpi-sub">Project memos</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">Saved Findings</div>
              <div className="kpi-value">{scoped.findings.length}</div>
              <div className="kpi-sub">Scoped insights</div>
            </div>
          </div>

          <div className="panel-card">
            <div className="panel-title">Project Objective & Isolation Scope</div>
            <p className="body-copy">
              {project.description ||
                'No project summary added yet. Use Edit Details to document your research scope and hypotheses.'}
            </p>
            <form className="inline-prompt-form" onSubmit={(e) => void handleStartChat(e)}>
              <input
                type="text"
                className="surface-input"
                placeholder={`Ask Research AI inside "${project.title}"...`}
                value={chatPrompt}
                onChange={(e) => setChatPrompt(e.target.value)}
              />
              <button
                type="submit"
                className="primary-btn"
                disabled={sendingChat || !chatPrompt.trim()}
              >
                {sendingChat ? 'Starting...' : 'Ask in Project'}
              </button>
            </form>
          </div>
        </div>
      )}

      {activeTab === 'conversations' && (
        <div className="workspace-tab-body">
          <form className="panel-card inline-prompt-form" onSubmit={(e) => void handleStartChat(e)}>
            <input
              type="text"
              className="surface-input"
              placeholder={`Start a new conversation scoped to ${project.title}...`}
              value={chatPrompt}
              onChange={(e) => setChatPrompt(e.target.value)}
            />
            <button
              type="submit"
              className="primary-btn"
              disabled={sendingChat || !chatPrompt.trim()}
            >
              {sendingChat ? 'Sending...' : 'New Project Chat'}
            </button>
          </form>

          {scoped.conversations.length === 0 ? (
            <div className="panel-card empty-state-card">
              <div className="empty-state-title">No conversations in this project yet</div>
              <p className="empty-state-sub">
                Start a prompt above to create a research thread isolated to {project.title}.
              </p>
            </div>
          ) : (
            <div className="item-stack">
              {scoped.conversations.map((conv) => (
                <div key={conv.id} className="panel-card row-card">
                  <div className="row-card-main">
                    <button
                      type="button"
                      className="row-card-title"
                      onClick={() => void handleOpenConv(conv.id)}
                    >
                      {conv.title}
                    </button>
                    <p className="row-card-sub">
                      {conv.lastMessagePreview || `${conv.messageCount} messages`}
                    </p>
                    <span className="tabular-meta">
                      {conv.tone} · {conv.thinkMode} · {formatShortDate(conv.updatedAt)}
                    </span>
                  </div>
                  <div className="row-actions">
                    <button
                      type="button"
                      className="secondary-btn is-compact"
                      onClick={() => void handleOpenConv(conv.id)}
                    >
                      Open Chat
                    </button>
                    <button
                      type="button"
                      className="ghost-btn is-danger is-compact"
                      onClick={() => void handleDeleteConv(conv.id)}
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === 'resources' && (
        <div className="workspace-tab-body">
          {storageProvisioned === false && (
            <div className="inline-alert is-info" role="status">
              {storageNote ||
                'URL references, notes, and extracted document text are saved in Cloud Firestore. Raw original file downloads are unavailable until Firebase Storage is provisioned.'}
            </div>
          )}
          <div className="two-col-grid">
            <form className="panel-card" onSubmit={(e) => void handleAddResource(e)}>
              <div className="panel-title-row">
                <span className="panel-title">Add Article or URL</span>
                <span className="tabular-meta">
                  Library {quota.used}/{quota.limit}
                </span>
              </div>
              <input
                className="surface-input"
                placeholder="Article or document title"
                value={resTitle}
                onChange={(e) => setResTitle(e.target.value)}
                required
              />
              <input
                type="url"
                className="surface-input"
                placeholder="Article URL (https://...)"
                value={resUrl}
                onChange={(e) => setResUrl(e.target.value)}
                maxLength={1000}
              />
              <textarea
                className="surface-textarea"
                rows={2}
                placeholder="Key citation or summary (optional)"
                value={resSummary}
                onChange={(e) => setResSummary(e.target.value)}
              />
              <div className="row-actions">
                <button
                  type="submit"
                  className="primary-btn"
                  disabled={savingResource || !resTitle.trim() || quota.isFull}
                >
                  {savingResource ? 'Saving...' : 'Save to Project'}
                </button>
                <button
                  type="button"
                  className="secondary-btn"
                  disabled={quota.isFull}
                  onClick={() => fileRef.current?.click()}
                >
                  Upload File
                </button>
              </div>
            </form>

            <div className="panel-card">
              <div className="panel-title">Attach from Research Library</div>
              <p className="body-copy">
                Link an existing library article or document into {project.title} without creating duplicates.
              </p>
              <select
                className="surface-select"
                aria-label="Select library resource to link"
                value={linkDocId}
                onChange={(e) => setLinkDocId(e.target.value)}
              >
                <option value="">Choose a library resource...</option>
                {unlinkedLibraryResources.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.title} ({d.sourceType})
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="secondary-btn"
                disabled={!linkDocId}
                onClick={() => void handleLinkExisting()}
              >
                Link to Project
              </button>
            </div>
          </div>

          {scoped.resources.length === 0 ? (
            <div className="panel-card empty-state-card">
              <div className="empty-state-title">No resources linked to this project</div>
              <p className="empty-state-sub">
                Add a reference URL, upload a document, or link an item from your Research Library.
              </p>
            </div>
          ) : (
            <div className="item-stack">
              {scoped.resources.map((doc) => (
                <div key={doc.id} className="panel-card row-card">
                  <div className="row-card-main">
                    <div className="row-card-title">{doc.title}</div>
                    {doc.sourceUrl && (
                      <a
                        className="source-link"
                        href={doc.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {doc.sourceUrl}
                      </a>
                    )}
                    {doc.summary && <p className="row-card-sub">{doc.summary}</p>}
                    {expandedTextDocId === doc.id && (
                      <pre className="extracted-text-box">
                        {doc.extractedText || loadedDocTexts[doc.id] || 'No extracted text stored.'}
                      </pre>
                    )}
                    <span className="tabular-meta">
                      {doc.sourceType} · {doc.fileName} · {formatShortDate(doc.updatedAt)}
                      {doc.sourceType === 'upload' && doc.storageStatus === 'firebase_storage'
                        ? ' · Original in Firebase Storage'
                        : doc.sourceType === 'upload' && doc.storageStatus === 'extracted_text_only'
                          ? ' · Text extracted (Storage unprovisioned)'
                          : ''}
                    </span>
                  </div>
                  <div className="row-actions">
                    {doc.sourceType === 'upload' && onInspectDocumentText && (
                      <button
                        type="button"
                        className="ghost-btn is-compact"
                        disabled={loadingTextDocId === doc.id}
                        onClick={() => void handleToggleExtractedText(doc)}
                      >
                        {loadingTextDocId === doc.id
                          ? 'Loading...'
                          : expandedTextDocId === doc.id
                            ? 'Hide Text'
                            : 'View Text'}
                      </button>
                    )}
                    {doc.sourceType === 'upload' && doc.storageStatus === 'firebase_storage' && (
                      <button
                        type="button"
                        className="ghost-btn is-compact"
                        onClick={() =>
                          void downloadOriginalDocument(doc.id, doc.fileName).catch((err) =>
                            setFeedback({
                              type: 'err',
                              text:
                                err instanceof Error
                                  ? err.message
                                  : 'Unable to download original file.',
                            })
                          )
                        }
                      >
                        Download
                      </button>
                    )}
                    <button
                      type="button"
                      className="secondary-btn is-compact"
                      onClick={() => void handleUnlinkDoc(doc.id)}
                    >
                      Unlink
                    </button>
                    <button
                      type="button"
                      className="ghost-btn is-danger is-compact"
                      onClick={() => void handleDeleteDoc(doc.id)}
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === 'notes' && (
        <div className="workspace-tab-body">
          <form className="panel-card" onSubmit={(e) => void handleCreateNoteSubmit(e)}>
            <div className="panel-title">New Project Note</div>
            <input
              className="surface-input"
              placeholder="Note title"
              value={noteTitle}
              onChange={(e) => setNoteTitle(e.target.value)}
              required
            />
            <textarea
              className="surface-textarea"
              rows={3}
              placeholder="Write research observations, methodology decisions, or synthesis notes..."
              value={noteBody}
              onChange={(e) => setNoteBody(e.target.value)}
              required
            />
            <div className="form-actions-end">
              <button
                type="submit"
                className="primary-btn"
                disabled={savingNote || !noteTitle.trim() || !noteBody.trim()}
              >
                {savingNote ? 'Saving...' : 'Save Note'}
              </button>
            </div>
          </form>

          {scoped.notes.length === 0 ? (
            <div className="panel-card empty-state-card">
              <div className="empty-state-title">No notes in this project yet</div>
              <p className="empty-state-sub">
                Capture working hypotheses and structured research notes scoped to {project.title}.
              </p>
            </div>
          ) : (
            <div className="item-stack">
              {scoped.notes.map((note) => {
                const isEditing = editingNoteId === note.id;
                return (
                  <div key={note.id} className="panel-card">
                    {isEditing ? (
                      <div className="project-edit-stack">
                        <input
                          className="surface-input"
                          value={editNoteTitle}
                          onChange={(e) => setEditNoteTitle(e.target.value)}
                        />
                        <textarea
                          className="surface-textarea"
                          rows={4}
                          value={editNoteBody}
                          onChange={(e) => setEditNoteBody(e.target.value)}
                        />
                        <div className="form-actions-end">
                          <button
                            type="button"
                            className="secondary-btn"
                            onClick={() => setEditingNoteId(null)}
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            className="primary-btn"
                            disabled={savingNote}
                            onClick={() => void handleSaveNoteEdit(note.id)}
                          >
                            Save Changes
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="panel-title-row">
                          <span className="panel-title">{note.title}</span>
                          <span className="tabular-meta">
                            Updated {formatShortDate(note.updatedAt || note.createdAt)}
                          </span>
                        </div>
                        <p className="body-copy pre-wrap">
                          {note.extractedText || note.summary || ''}
                        </p>
                        <div className="form-actions-end">
                          <button
                            type="button"
                            className="secondary-btn is-compact"
                            onClick={() => {
                              setEditingNoteId(note.id);
                              setEditNoteTitle(note.title);
                              setEditNoteBody(note.extractedText || note.summary || '');
                            }}
                          >
                            Edit Note
                          </button>
                          <button
                            type="button"
                            className="ghost-btn is-danger is-compact"
                            onClick={() => void handleDeleteDoc(note.id)}
                          >
                            Delete
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {activeTab === 'findings' && (
        <div className="workspace-tab-body">
          <form className="panel-card" onSubmit={(e) => void handleAddFinding(e)}>
            <div className="panel-title">Save Finding to Project</div>
            <div className="form-grid-2">
              <input
                className="surface-input"
                placeholder="Finding title"
                value={findingTitle}
                onChange={(e) => setFindingTitle(e.target.value)}
                required
              />
              <select
                className="surface-select"
                aria-label="Finding type"
                value={findingKind}
                onChange={(e) =>
                  setFindingKind(
                    e.target.value as 'finding' | 'bookmark' | 'citation'
                  )
                }
              >
                <option value="finding">Finding</option>
                <option value="bookmark">Bookmark</option>
                <option value="citation">Citation</option>
              </select>
            </div>
            <textarea
              className="surface-textarea"
              rows={3}
              placeholder="Key insight, evidence excerpt, or citation text..."
              value={findingExcerpt}
              onChange={(e) => setFindingExcerpt(e.target.value)}
              required
            />
            <div className="form-actions-end">
              <button
                type="submit"
                className="primary-btn"
                disabled={savingFinding || !findingTitle.trim() || !findingExcerpt.trim()}
              >
                {savingFinding ? 'Saving...' : 'Save Finding'}
              </button>
            </div>
          </form>

          {scoped.findings.length === 0 ? (
            <div className="panel-card empty-state-card">
              <div className="empty-state-title">No saved findings in this project yet</div>
              <p className="empty-state-sub">
                Bookmark AI responses from project conversations or log a key finding above.
              </p>
            </div>
          ) : (
            <div className="item-stack">
              {scoped.findings.map((finding) => (
                <div key={finding.id} className="panel-card">
                  <div className="panel-title-row">
                    <span className="panel-title">{finding.title}</span>
                    <span className="status-tag">{finding.kind}</span>
                  </div>
                  <p className="body-copy pre-wrap">{finding.excerpt}</p>
                  <div className="project-card-footer">
                    <span className="tabular-meta">
                      {finding.sourceLabel || 'Project Insight'} ·{' '}
                      {formatShortDate(finding.createdAt)}
                    </span>
                    <div className="row-actions">
                      {finding.conversationId && (
                        <button
                          type="button"
                          className="secondary-btn is-compact"
                          onClick={() =>
                            void handleOpenConv(finding.conversationId!)
                          }
                        >
                          Open Conversation
                        </button>
                      )}
                      <button
                        type="button"
                        className="ghost-btn is-danger is-compact"
                        onClick={() => void handleDeleteFindingItem(finding.id)}
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
