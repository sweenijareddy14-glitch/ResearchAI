import React from 'react';
import type { ViewMode } from '../lib/workspaceUtils';

interface WorkspaceLauncherDrawerProps {
  open: boolean;
  currentView: ViewMode;
  activeProjectId?: string;
  activeProjectTitle?: string;
  onClose: () => void;
  onNavigate: (
    view: 'projects' | 'project-workspace' | 'library' | 'saved' | 'settings',
    projectId?: string
  ) => void;
}

export function WorkspaceLauncherDrawer({
  open,
  currentView,
  activeProjectId,
  activeProjectTitle,
  onClose,
  onNavigate,
}: WorkspaceLauncherDrawerProps) {
  if (!open) return null;

  const hasSelectedProject = Boolean(activeProjectId);

  return (
    <div
      className="suite-backdrop"
      role="presentation"
      onClick={onClose}
    >
      <nav
        id="workspaceLauncherDrawer"
        className="suite-drawer"
        role="dialog"
        aria-modal="false"
        aria-label="Research Workspace Menu"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="suite-drawer-head">
          <div>
            <div className="suite-drawer-title">Workspace Suite</div>
            <div className="suite-drawer-sub">Dedicated research tools</div>
          </div>
          <button
            type="button"
            className="popover-close"
            onClick={onClose}
            aria-label="Close workspace menu"
          >
            Close
          </button>
        </div>

        <div className="suite-nav-list">
          <button
            type="button"
            className={`suite-nav-item ${currentView === 'projects' ? 'is-active' : ''}`}
            onClick={() => onNavigate('projects')}
          >
            <span className="suite-nav-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
              </svg>
            </span>
            <span className="suite-nav-text">
              <span className="suite-nav-label">Research Projects</span>
              <span className="suite-nav-desc">Manage isolated study workspaces</span>
            </span>
          </button>

          <button
            type="button"
            disabled={!hasSelectedProject}
            className={`suite-nav-item ${currentView === 'project-workspace' ? 'is-active' : ''}`}
            onClick={() => {
              if (activeProjectId) {
                onNavigate('project-workspace', activeProjectId);
              }
            }}
          >
            <span className="suite-nav-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="4" width="18" height="16" rx="2" />
                <path d="M9 4v16" />
                <path d="M13 9h5" />
                <path d="M13 13h5" />
              </svg>
            </span>
            <span className="suite-nav-text">
              <span className="suite-nav-label">Project Workspace</span>
              <span className="suite-nav-desc">
                {hasSelectedProject
                  ? activeProjectTitle || 'Open active project workspace'
                  : 'Select a project first'}
              </span>
            </span>
          </button>

          <button
            type="button"
            className={`suite-nav-item ${currentView === 'library' ? 'is-active' : ''}`}
            onClick={() => onNavigate('library')}
          >
            <span className="suite-nav-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20" />
              </svg>
            </span>
            <span className="suite-nav-text">
              <span className="suite-nav-label">Research Library</span>
              <span className="suite-nav-desc">PDFs, articles, and reference URLs</span>
            </span>
          </button>

          <button
            type="button"
            className={`suite-nav-item ${currentView === 'saved' ? 'is-active' : ''}`}
            onClick={() => onNavigate('saved')}
          >
            <span className="suite-nav-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                <path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z" />
              </svg>
            </span>
            <span className="suite-nav-text">
              <span className="suite-nav-label">Saved Findings</span>
              <span className="suite-nav-desc">Bookmarks, quotes, and citations</span>
            </span>
          </button>

          <div className="suite-nav-divider" aria-hidden="true" />

          <button
            type="button"
            className={`suite-nav-item ${currentView === 'settings' ? 'is-active' : ''}`}
            onClick={() => onNavigate('settings')}
          >
            <span className="suite-nav-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
                <circle cx="12" cy="12" r="3" />
              </svg>
            </span>
            <span className="suite-nav-text">
              <span className="suite-nav-label">Settings</span>
              <span className="suite-nav-desc">Tone, reasoning mode, and motion</span>
            </span>
          </button>
        </div>
      </nav>
    </div>
  );
}
