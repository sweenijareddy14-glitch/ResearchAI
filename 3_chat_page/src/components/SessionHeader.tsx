import React from 'react';
import { ArrowLeft } from 'lucide-react';

interface SessionHeaderProps {
  onBack: () => void;
}

export const SessionHeader: React.FC<SessionHeaderProps> = ({ onBack }) => {
  return (
    <header className="session-top-bar" aria-label="Research Chat Session">
      <div className="session-top-left">
        <button
          type="button"
          className="session-back-btn"
          aria-label="Back to Research Chat"
          onClick={onBack}
        >
          <ArrowLeft size={16} aria-hidden="true" />
        </button>
        <span className="session-top-title">
          Research Chat{' '}
          <span className="session-top-sep" aria-hidden="true">
            ·
          </span>{' '}
          <span className="session-top-accent">Session</span>
        </span>
      </div>
    </header>
  );
};
