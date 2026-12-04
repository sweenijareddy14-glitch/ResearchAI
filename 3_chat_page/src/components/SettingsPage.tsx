import React, { useState } from 'react';

interface SettingsPageProps {
  tone: 'Normal' | 'Concise' | 'Detailed';
  thinkMode: 'Deep Think' | 'Fast Reply' | 'Forecast Sim';
  reduceAnimations: boolean;
  showStarterPrompts: boolean;
  isLoading?: boolean;
  loadError?: string | null;
  onRetry?: () => void;
  onUpdateSettings: (updates: {
    tone?: 'Normal' | 'Concise' | 'Detailed';
    thinkMode?: 'Deep Think' | 'Fast Reply' | 'Forecast Sim';
    reduceAnimations?: boolean;
    showStarterPrompts?: boolean;
  }) => Promise<void>;
}

export function SettingsPage({
  tone,
  thinkMode,
  reduceAnimations,
  showStarterPrompts,
  isLoading = false,
  loadError,
  onRetry,
  onUpdateSettings,
}: SettingsPageProps) {
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const applySetting = async (
    key: string,
    updates: {
      tone?: 'Normal' | 'Concise' | 'Detailed';
      thinkMode?: 'Deep Think' | 'Fast Reply' | 'Forecast Sim';
      reduceAnimations?: boolean;
      showStarterPrompts?: boolean;
    },
    successLabel: string
  ) => {
    setSavingKey(key);
    setFeedback(null);
    try {
      await onUpdateSettings(updates);
      setFeedback({ type: 'ok', text: successLabel });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to save setting.',
      });
    } finally {
      setSavingKey(null);
    }
  };

  return (
    <section className="page-container" aria-label="Settings">
      <div className="page-header-row">
        <div>
          <h1 className="page-title">Settings</h1>
          <p className="page-subtitle">
            Configure default assistant behavior and research workspace preferences.
          </p>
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

      {feedback && (
        <div className={`inline-alert ${feedback.type === 'err' ? 'is-error' : 'is-success'}`}>
          {feedback.text}
        </div>
      )}

      {isLoading ? (
        <div className="settings-stack">
          <div className="panel-card skeleton-card" />
          <div className="panel-card skeleton-card" />
        </div>
      ) : (
      <div className="settings-stack">
        <div className="panel-card">
          <div className="panel-title">Assistant Defaults</div>

          <div className="setting-row">
            <div>
              <div className="setting-name">Default Response Tone</div>
              <div className="setting-desc">
                Controls verbosity and structure across new Research Chat replies.
              </div>
            </div>
            <div className="segmented-toggle" role="group" aria-label="Default response tone">
              {(['Normal', 'Concise', 'Detailed'] as const).map((opt) => (
                <button
                  key={opt}
                  type="button"
                  disabled={savingKey === 'tone'}
                  className={`seg-btn ${tone === opt ? 'is-active' : ''}`}
                  onClick={() =>
                    void applySetting(
                      'tone',
                      { tone: opt },
                      `Default response tone saved: ${opt}.`
                    )
                  }
                >
                  {opt}
                </button>
              ))}
            </div>
          </div>

          <div className="setting-row">
            <div>
              <div className="setting-name">AI Reasoning Mode</div>
              <div className="setting-desc">
                Select how the Research AI analyses questions and attached sources by default.
              </div>
            </div>
            <div className="segmented-toggle" role="group" aria-label="AI reasoning mode">
              {(['Deep Think', 'Fast Reply', 'Forecast Sim'] as const).map((opt) => (
                <button
                  key={opt}
                  type="button"
                  disabled={savingKey === 'thinkMode'}
                  className={`seg-btn ${thinkMode === opt ? 'is-active' : ''}`}
                  onClick={() =>
                    void applySetting(
                      'thinkMode',
                      { thinkMode: opt },
                      `Default reasoning mode saved: ${opt}.`
                    )
                  }
                >
                  {opt}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="panel-card">
          <div className="panel-title">Interface Preferences</div>

          <div className="setting-row">
            <div>
              <div className="setting-name">Research Orb & Motion</div>
              <div className="setting-desc">
                Keep full fluid sphere motion active or switch to a steady static frame.
              </div>
            </div>
            <div className="segmented-toggle" role="group" aria-label="Orb and interface animations">
              <button
                type="button"
                disabled={savingKey === 'reduceAnimations'}
                className={`seg-btn ${!reduceAnimations ? 'is-active' : ''}`}
                onClick={() =>
                  void applySetting(
                    'reduceAnimations',
                    { reduceAnimations: false },
                    'Standard orb animations enabled.'
                  )
                }
              >
                Animated
              </button>
              <button
                type="button"
                disabled={savingKey === 'reduceAnimations'}
                className={`seg-btn ${reduceAnimations ? 'is-active' : ''}`}
                onClick={() =>
                  void applySetting(
                    'reduceAnimations',
                    { reduceAnimations: true },
                    'Reduced motion enabled.'
                  )
                }
              >
                Reduced
              </button>
            </div>
          </div>

          <div className="setting-row">
            <div>
              <div className="setting-name">Starter Prompt Suggestions</div>
              <div className="setting-desc">
                Display curated starter prompts in Recent Conversations when no chat history exists yet.
              </div>
            </div>
            <div className="segmented-toggle" role="group" aria-label="Starter prompt suggestions">
              <button
                type="button"
                disabled={savingKey === 'showStarterPrompts'}
                className={`seg-btn ${showStarterPrompts ? 'is-active' : ''}`}
                onClick={() =>
                  void applySetting(
                    'showStarterPrompts',
                    { showStarterPrompts: true },
                    'Starter prompt suggestions enabled.'
                  )
                }
              >
                Show
              </button>
              <button
                type="button"
                disabled={savingKey === 'showStarterPrompts'}
                className={`seg-btn ${!showStarterPrompts ? 'is-active' : ''}`}
                onClick={() =>
                  void applySetting(
                    'showStarterPrompts',
                    { showStarterPrompts: false },
                    'Starter prompt suggestions hidden.'
                  )
                }
              >
                Hide
              </button>
            </div>
          </div>
        </div>
      </div>
      )}
    </section>
  );
}
