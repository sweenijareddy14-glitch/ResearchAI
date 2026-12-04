import React from 'react';
import { Mic, Plus, ArrowUp, X } from 'lucide-react';
import type { ResearchDocument } from '../lib/api';

export type ComposerTone = 'Normal' | 'Concise' | 'Detailed';
export type ComposerThinkMode = 'Deep Think' | 'Fast Reply' | 'Forecast Sim';
export type OpenChipMenuType = 'attach' | 'tone' | 'think' | null;

interface ChatComposerProps {
  variant: 'hero' | 'thread';
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  placeholder: string;
  ariaLabel: string;
  isSending: boolean;
  tone: ComposerTone;
  think: ComposerThinkMode;
  onSelectTone: (tone: ComposerTone) => void;
  onSelectThink: (think: ComposerThinkMode) => void;
  openChipMenu: OpenChipMenuType;
  setOpenChipMenu: (next: OpenChipMenuType) => void;
  attachedDocId: string | null;
  attachedLabel: string | null;
  onSelectLibraryDoc: (doc: ResearchDocument) => void;
  onClearAttachment: () => void;
  onTriggerUpload: () => void;
  libraryItems: ResearchDocument[];
  listening: boolean;
  onVoiceInput: () => void;
  sendAriaLabel?: string;
}

export const ChatComposer: React.FC<ChatComposerProps> = ({
  variant,
  value,
  onChange,
  onSubmit,
  textareaRef,
  placeholder,
  ariaLabel,
  isSending,
  tone,
  think,
  onSelectTone,
  onSelectThink,
  openChipMenu,
  setOpenChipMenu,
  attachedDocId,
  attachedLabel,
  onSelectLibraryDoc,
  onClearAttachment,
  onTriggerUpload,
  libraryItems,
  listening,
  onVoiceInput,
  sendAriaLabel = 'Send message',
}) => {
  return (
    <form
      className={`composer ${variant === 'thread' ? 'is-thread-composer' : ''}`}
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      {attachedLabel && (
        <div className="composer-attachment-bar">
          <div className="composer-attachment-chip">
            <span className="composer-attachment-title" title={attachedLabel}>
              {attachedLabel}
            </span>
            <button
              type="button"
              className="composer-attachment-remove"
              aria-label={`Remove attached document ${attachedLabel}`}
              onClick={onClearAttachment}
            >
              <X size={13} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      <textarea
        ref={textareaRef}
        className="composer-input"
        placeholder={placeholder}
        rows={1}
        aria-label={ariaLabel}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            onSubmit();
          }
        }}
      />

      <div className="composer-toolbar">
        <div className="composer-chips-left">
          <div className="chip-wrap">
            <button
              type="button"
              className={`chip-btn is-plus ${attachedLabel ? 'is-active' : ''}`}
              aria-label="Add context or upload document"
              title={attachedLabel || 'Attach document or research context'}
              onClick={(e) => {
                e.stopPropagation();
                setOpenChipMenu(openChipMenu === 'attach' ? null : 'attach');
              }}
            >
              <Plus size={15} aria-hidden="true" />
            </button>

            {openChipMenu === 'attach' && (
              <div className="chip-menu chip-menu-attach" role="menu">
                <button
                  type="button"
                  className="chip-menu-item"
                  onClick={() => {
                    setOpenChipMenu(null);
                    onTriggerUpload();
                  }}
                >
                  Upload Document (.txt, .md, .pdf)
                </button>
                {libraryItems.slice(0, 6).map((doc) => (
                  <button
                    key={doc.id}
                    type="button"
                    className={`chip-menu-item ${attachedDocId === doc.id ? 'is-selected' : ''}`}
                    onClick={() => {
                      onSelectLibraryDoc(doc);
                      setOpenChipMenu(null);
                      textareaRef.current?.focus();
                    }}
                  >
                    <span className="chip-menu-doc-title">{doc.title}</span>
                  </button>
                ))}
                {attachedLabel && (
                  <button
                    type="button"
                    className="chip-menu-item"
                    onClick={() => {
                      onClearAttachment();
                      setOpenChipMenu(null);
                    }}
                  >
                    Clear Attachment
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="chip-wrap">
            <button
              type="button"
              className="chip-btn"
              onClick={(e) => {
                e.stopPropagation();
                setOpenChipMenu(openChipMenu === 'tone' ? null : 'tone');
              }}
            >
              <span>{tone}</span>
              <span aria-hidden="true">▾</span>
            </button>
            {openChipMenu === 'tone' && (
              <div className="chip-menu" role="menu">
                {(['Normal', 'Concise', 'Detailed'] as const).map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    className={`chip-menu-item ${tone === opt ? 'is-selected' : ''}`}
                    onClick={() => {
                      onSelectTone(opt);
                      setOpenChipMenu(null);
                    }}
                  >
                    {opt}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="chip-wrap">
            <button
              type="button"
              className="chip-btn"
              onClick={(e) => {
                e.stopPropagation();
                setOpenChipMenu(openChipMenu === 'think' ? null : 'think');
              }}
            >
              <span>{think}</span>
              <span aria-hidden="true">▾</span>
            </button>
            {openChipMenu === 'think' && (
              <div className="chip-menu" role="menu">
                {(['Deep Think', 'Fast Reply', 'Forecast Sim'] as const).map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    className={`chip-menu-item ${think === opt ? 'is-selected' : ''}`}
                    onClick={() => {
                      onSelectThink(opt);
                      setOpenChipMenu(null);
                    }}
                  >
                    {opt}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="composer-chips-right">
          <button
            type="button"
            className={`voice-btn ${listening ? 'is-listening' : ''}`}
            aria-label="Voice input"
            title="Voice input"
            onClick={onVoiceInput}
          >
            <Mic size={16} aria-hidden="true" />
          </button>

          <button
            type="submit"
            className="send-btn"
            aria-label={sendAriaLabel}
            disabled={isSending}
          >
            <ArrowUp size={16} aria-hidden="true" />
          </button>
        </div>
      </div>
    </form>
  );
};
