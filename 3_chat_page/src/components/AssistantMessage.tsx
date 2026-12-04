import React from 'react';
import {
  AlertTriangle,
  Bookmark,
  Check,
  Copy,
  Download,
  FileText,
} from 'lucide-react';
import type { AttachedDocumentMeta, ChatMessage } from '../lib/api';
import { MarkdownMessage } from './MarkdownMessage';
import { ORB_IMAGE_SRC } from './ResearchOrb';

interface AssistantMessageProps {
  msg: ChatMessage;
  msgKey: string;
  sources: AttachedDocumentMeta[];
  isCopied: boolean;
  isSaved: boolean;
  onCopy: (msgKey: string, text: string) => void;
  onDownload: (msg: ChatMessage, sources: AttachedDocumentMeta[]) => void;
  onBookmark: (msg: ChatMessage, msgKey: string) => void;
}

export const AssistantMessage: React.FC<AssistantMessageProps> = ({
  msg,
  msgKey,
  sources,
  isCopied,
  isSaved,
  onCopy,
  onDownload,
  onBookmark,
}) => {
  return (
    <div className="assistant-turn" data-testid="assistant-message">
      <div className="assistant-turn-head">
        <span className="assistant-turn-identity">
          <span className="chat-orb-mini is-inline" aria-hidden="true">
            <img src={ORB_IMAGE_SRC} alt="" referrerPolicy="no-referrer" />
          </span>
          <span className="assistant-turn-author">Research AI</span>
        </span>
        {sources.length > 0 && (
          <div className="assistant-sources-line">
            {sources.map((src) => (
              <span
                key={src.id || src.title}
                className={`assistant-source-ref ${src.truncated ? 'is-truncated' : ''}`}
                title={
                  src.truncationReason ||
                  (src.truncated
                    ? 'Document exceeded extraction limit; analyzed excerpt.'
                    : 'Full indexed document text used')
                }
              >
                <FileText size={12} aria-hidden="true" />
                <span>
                  {src.title}
                  {src.truncated ? ' (excerpt)' : ''}
                </span>
              </span>
            ))}
          </div>
        )}
      </div>

      {msg.warnings && msg.warnings.length > 0 && (
        <div className="msg-doc-warning">
          <AlertTriangle size={13} aria-hidden="true" />
          <span>{msg.warnings.join(' ')}</span>
        </div>
      )}

      <MarkdownMessage content={msg.text} />

      {msg.metrics && msg.metrics.length > 0 && (
        <div className="msg-metrics">
          {msg.metrics.map((m) => (
            <div className="msg-metric-box" key={m.label}>
              <div className="msg-metric-label">{m.label}</div>
              <div className="msg-metric-val">{m.val}</div>
              <div className="msg-metric-delta">{m.delta}</div>
            </div>
          ))}
        </div>
      )}

      <div className="msg-actions-row">
        <button
          type="button"
          className={`msg-action-btn ${isCopied ? 'is-done' : ''}`}
          aria-label="Copy response"
          onClick={() => onCopy(msgKey, msg.text)}
        >
          {isCopied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
          <span>{isCopied ? 'Copied' : 'Copy'}</span>
        </button>

        <button
          type="button"
          className="msg-action-btn"
          aria-label="Download response"
          onClick={() => onDownload(msg, sources)}
        >
          <Download size={14} aria-hidden="true" />
          <span>Download</span>
        </button>

        <button
          type="button"
          className={`msg-action-btn ${isSaved ? 'is-done' : ''}`}
          aria-label="Save Finding"
          onClick={() => onBookmark(msg, msgKey)}
        >
          {isSaved ? <Check size={14} aria-hidden="true" /> : <Bookmark size={14} aria-hidden="true" />}
          <span>{isSaved ? 'Saved' : 'Save Finding'}</span>
        </button>
      </div>
    </div>
  );
};
