import React, { useMemo, useRef, useState } from 'react';
import type { ResearchDocument, ResearchProject } from '../lib/api';
import { downloadOriginalDocument } from '../lib/api';
import {
  detectDuplicateLibraryResource,
  formatShortDate,
  getLibraryQuota,
  getLibraryResources,
} from '../lib/workspaceUtils';

interface LibraryPageProps {
  documents: ResearchDocument[];
  projects: ResearchProject[];
  libraryLimit: number;
  isLoading: boolean;
  loadError?: string | null;
  onRetry?: () => void;
  storageProvisioned?: boolean;
  storageNote?: string;
  onInspectDocumentText?: (docId: string) => Promise<ResearchDocument>;
  onSaveArticle: (payload: {
    title: string;
    sourceType: 'article' | 'url';
    sourceUrl?: string;
    summary?: string;
    projectId?: string;
  }) => Promise<void>;
  onUploadFile: (
    file: File,
    projectId?: string
  ) => Promise<{
    document?: ResearchDocument;
    storageProvisioned?: boolean;
    storageNote?: string;
  } | void>;
  onAttachToChat: (doc: ResearchDocument) => void;
  onAssignProject: (docId: string, projectId: string) => Promise<void>;
  onDeleteDocument: (docId: string) => Promise<void>;
}

export function LibraryPage({
  documents,
  projects,
  libraryLimit,
  isLoading,
  loadError,
  onRetry,
  storageProvisioned,
  storageNote,
  onInspectDocumentText,
  onSaveArticle,
  onUploadFile,
  onAttachToChat,
  onAssignProject,
  onDeleteDocument,
}: LibraryPageProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [titleInput, setTitleInput] = useState('');
  const [urlInput, setUrlInput] = useState('');
  const [summaryInput, setSummaryInput] = useState('');
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'links' | 'uploads'>('all');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [expandedTextDocId, setExpandedTextDocId] = useState<string | null>(null);
  const [loadingTextDocId, setLoadingTextDocId] = useState<string | null>(null);
  const [loadedDocTexts, setLoadedDocTexts] = useState<Record<string, string>>({});

  const libraryItems = useMemo(() => getLibraryResources(documents), [documents]);
  const quota = useMemo(
    () => getLibraryQuota(documents, libraryLimit),
    [documents, libraryLimit]
  );

  const filteredItems = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return libraryItems.filter((doc) => {
      if (typeFilter === 'links' && doc.sourceType === 'upload') return false;
      if (typeFilter === 'uploads' && doc.sourceType !== 'upload') return false;
      if (!q) return true;
      return (
        doc.title.toLowerCase().includes(q) ||
        (doc.sourceUrl || '').toLowerCase().includes(q) ||
        (doc.summary || '').toLowerCase().includes(q) ||
        doc.fileName.toLowerCase().includes(q)
      );
    });
  }, [libraryItems, typeFilter, searchTerm]);

  const projectMap = useMemo(() => {
    const map = new Map<string, string>();
    projects.forEach((p) => map.set(p.id, p.title));
    return map;
  }, [projects]);

  const handleAddReference = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = titleInput.trim();
    const cleanUrl = urlInput.trim();
    if (!cleanTitle || submitting) return;

    if (quota.isFull) {
      setFeedback({
        type: 'err',
        text: `Library limit reached (${quota.limit} items max). Remove an older item first.`,
      });
      return;
    }

    const sourceType: 'url' | 'article' = cleanUrl ? 'url' : 'article';
    const dup = detectDuplicateLibraryResource(documents, {
      title: cleanTitle,
      sourceType,
      sourceUrl: cleanUrl || undefined,
      projectId: selectedProjectId || undefined,
    });
    if (dup) {
      setFeedback({ type: 'err', text: dup });
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    try {
      await onSaveArticle({
        title: cleanTitle,
        sourceType,
        sourceUrl: cleanUrl || undefined,
        summary: summaryInput.trim() || undefined,
        projectId: selectedProjectId || undefined,
      });
      setTitleInput('');
      setUrlInput('');
      setSummaryInput('');
      setFeedback({ type: 'ok', text: `Saved "${cleanTitle}" to Research Library.` });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to save resource.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (quota.isFull) {
      setFeedback({
        type: 'err',
        text: `Library limit reached (${quota.limit} items max). Remove an older item before uploading.`,
      });
      return;
    }

    const dup = detectDuplicateLibraryResource(documents, {
      title: file.name,
      fileName: file.name,
      sizeBytes: file.size,
      sourceType: 'upload',
      projectId: selectedProjectId || undefined,
    });
    if (dup) {
      setFeedback({ type: 'err', text: dup });
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await onUploadFile(file, selectedProjectId || undefined);
      const storageMsg =
        res && res.storageProvisioned === false && res.storageNote
          ? ` ${res.storageNote}`
          : res && res.storageProvisioned
            ? ' Original file stored in Firebase Storage.'
            : '';
      setFeedback({
        type: 'ok',
        text: `Extracted & indexed "${file.name}" into Research Library.${storageMsg}`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Document upload failed.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleAssign = async (docId: string, projectId: string) => {
    setFeedback(null);
    try {
      await onAssignProject(docId, projectId);
      setFeedback({ type: 'ok', text: 'Updated project assignment.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to update project assignment.',
      });
    }
  };

  const handleRemoveDoc = async (docId: string) => {
    setFeedback(null);
    try {
      await onDeleteDocument(docId);
      if (expandedTextDocId === docId) setExpandedTextDocId(null);
      setFeedback({ type: 'ok', text: 'Removed resource from Research Library.' });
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

  const quotaPct = Math.min(100, Math.round((quota.used / quota.limit) * 100));

  return (
    <section className="page-container" aria-label="Research Library">
      <input
        ref={fileRef}
        type="file"
        accept=".txt,.md,.csv,.json,.pdf"
        style={{ display: 'none' }}
        onChange={(e) => void handleFileChange(e)}
      />

      <div className="page-header-row">
        <div>
          <h1 className="page-title">Research Library</h1>
          <p className="page-subtitle">
            Lightweight collection of saved articles, links, and uploaded source documents.
          </p>
        </div>

        <div className="quota-box">
          <div className="quota-head">
            <span>Library Capacity</span>
            <span className="tabular-meta">
              {quota.used} / {quota.limit} saved
            </span>
          </div>
          <div className="alloc-track">
            <div className="alloc-fill" style={{ width: `${quotaPct}%` }} />
          </div>
        </div>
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

      {storageProvisioned === false && (
        <div className="inline-alert is-info" role="status">
          {storageNote ||
            'URL references, notes, and extracted document text are saved in Cloud Firestore. Raw original file downloads are unavailable until Firebase Storage is provisioned.'}
        </div>
      )}

      {feedback && (
        <div className={`inline-alert ${feedback.type === 'err' ? 'is-error' : 'is-success'}`}>
          {feedback.text}
        </div>
      )}

      <div className="two-col-grid">
        <form className="panel-card" onSubmit={(e) => void handleAddReference(e)}>
          <div className="panel-title">Save Article URL or Reference</div>
          <div className="form-grid-2">
            <label className="field-group">
              <span className="field-label">Article / Reference Title</span>
              <input
                type="text"
                className="surface-input"
                placeholder="e.g., Scaling Monosemanticity Paper"
                value={titleInput}
                onChange={(e) => setTitleInput(e.target.value)}
                required
                maxLength={240}
              />
            </label>
            <label className="field-group">
              <span className="field-label">Article URL (optional)</span>
              <input
                type="url"
                className="surface-input"
                placeholder="https://arxiv.org/abs/..."
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                maxLength={1000}
              />
            </label>
          </div>
          <div className="form-grid-2">
            <label className="field-group">
              <span className="field-label">Assign to Project (optional)</span>
              <select
                className="surface-select"
                value={selectedProjectId}
                onChange={(e) => setSelectedProjectId(e.target.value)}
              >
                <option value="">General Library (unassigned)</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
              </select>
            </label>
            <label className="field-group">
              <span className="field-label">Citation / Summary Note (optional)</span>
              <input
                type="text"
                className="surface-input"
                placeholder="Key takeaway or citation string"
                value={summaryInput}
                onChange={(e) => setSummaryInput(e.target.value)}
                maxLength={500}
              />
            </label>
          </div>
          <div className="form-actions-end">
            <button
              type="submit"
              className="primary-btn"
              disabled={submitting || quota.isFull || !titleInput.trim()}
            >
              {quota.isFull ? 'Library Full (25 Max)' : submitting ? 'Saving...' : 'Save Reference'}
            </button>
          </div>
        </form>

        <div className="panel-card upload-drop-card">
          <div className="panel-title">Upload Research Document</div>
          <p className="body-copy">
            Upload `.txt`, `.md`, `.csv`, `.json`, or `.pdf` files up to 5 MB. Duplicate files and URLs are automatically prevented to keep your library clean.
          </p>
          <div className="upload-meta-row">
            <span className="tabular-meta">{quota.remaining} slots remaining</span>
            <button
              type="button"
              className="primary-btn"
              disabled={submitting || quota.isFull}
              onClick={() => fileRef.current?.click()}
            >
              Upload Document
            </button>
          </div>
        </div>
      </div>

      <div className="toolbar-row">
        <div className="segmented-toggle" role="tablist" aria-label="Filter library resources">
          <button
            type="button"
            className={`seg-btn ${typeFilter === 'all' ? 'is-active' : ''}`}
            onClick={() => setTypeFilter('all')}
          >
            All ({libraryItems.length})
          </button>
          <button
            type="button"
            className={`seg-btn ${typeFilter === 'links' ? 'is-active' : ''}`}
            onClick={() => setTypeFilter('links')}
          >
            Articles & URLs
          </button>
          <button
            type="button"
            className={`seg-btn ${typeFilter === 'uploads' ? 'is-active' : ''}`}
            onClick={() => setTypeFilter('uploads')}
          >
            Uploaded Files
          </button>
        </div>

        <input
          type="search"
          className="surface-input toolbar-search"
          placeholder="Search library by title, URL, or filename..."
          aria-label="Search library"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
        />
      </div>

      {isLoading ? (
        <div className="item-stack">
          {[1, 2].map((n) => (
            <div key={n} className="panel-card skeleton-card" />
          ))}
        </div>
      ) : filteredItems.length === 0 ? (
        libraryItems.length === 0 && loadError ? (
          <div className="panel-card empty-state-card">
            <div className="empty-state-title">Unable to load Research Library</div>
            <p className="empty-state-sub">{loadError}</p>
            {onRetry && (
              <button type="button" className="primary-btn" onClick={onRetry}>
                Retry Loading Library
              </button>
            )}
          </div>
        ) : (
          <div className="panel-card empty-state-card">
            <div className="empty-state-title">
              {libraryItems.length === 0
                ? 'Your Research Library is empty'
                : 'No matching resources found'}
            </div>
            <p className="empty-state-sub">
              {libraryItems.length === 0
                ? 'Save an article URL, paste a citation reference, or upload a document above.'
                : 'Try a different search keyword or resource filter.'}
            </p>
          </div>
        )
      ) : (
        <div className="item-stack">
          {filteredItems.map((doc) => (
            <article key={doc.id} className="panel-card row-card">
              <div className="row-card-main">
                <div className="row-title-meta">
                  <span className="row-card-title">{doc.title}</span>
                  <span className="status-tag">{doc.sourceType}</span>
                </div>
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
                    {doc.fileName} · {Math.max(1, Math.round((doc.sizeBytes || 0) / 1024))} KB ·{' '}
                    {doc.projectId && projectMap.get(doc.projectId)
                      ? `Project: ${projectMap.get(doc.projectId)}`
                      : 'General Library'}{' '}
                    · {formatShortDate(doc.updatedAt || doc.createdAt)}
                    {doc.sourceType === 'upload' && doc.storageStatus === 'firebase_storage'
                      ? ' · Original in Firebase Storage'
                      : doc.sourceType === 'upload' && doc.storageStatus === 'extracted_text_only'
                        ? ' · Text extracted (Storage unprovisioned)'
                        : ''}
                  </span>
                </div>

                <div className="row-actions">
                  <select
                    className="surface-select is-compact"
                    aria-label={`Assign ${doc.title} to project`}
                    value={doc.projectId || ''}
                    onChange={(e) => void handleAssign(doc.id, e.target.value)}
                  >
                    <option value="">No project</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.title}
                      </option>
                    ))}
                  </select>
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
                    onClick={() => onAttachToChat(doc)}
                  >
                    Ask AI
                  </button>
                  <button
                    type="button"
                    className="ghost-btn is-danger is-compact"
                    onClick={() => void handleRemoveDoc(doc.id)}
                  >
                    Remove
                  </button>
                </div>
              </article>
            ))}
        </div>
      )}
    </section>
  );
}
