'use client';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface HostBarProps {
  sessionId: string;
  phase: 'nominating' | 'voting' | 'results';
  // nominating phase
  submittedCount?: number;
  totalCount?: number;
  ballotConfirmPending?: boolean;
  canAdvance?: boolean;
  onAdvanceToVoting?: () => void;
  advancing?: boolean;
  // voting phase
  votedCount?: number;
  onTabulate?: () => void;
  tabulating?: boolean;
  // results phase
  onClose?: () => void;
  closing?: boolean;
}

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

const barStyle: React.CSSProperties = {
  background: '#fff7ed',
  borderBottom: '2px solid #fed7aa',
  padding: '0.6rem 1.25rem',
  display: 'flex',
  alignItems: 'center',
  gap: '1rem',
  flexWrap: 'wrap',
  fontSize: '0.85rem',
};

const labelStyle: React.CSSProperties = {
  fontWeight: 700,
  color: '#c2410c',
  flexShrink: 0,
};

const baseButtonStyle: React.CSSProperties = {
  padding: '0.35rem 0.85rem',
  borderRadius: 6,
  border: 'none',
  fontWeight: 600,
  fontSize: '0.85rem',
  cursor: 'pointer',
};

const actionButtonStyle: React.CSSProperties = {
  ...baseButtonStyle,
  background: '#f97316',
  color: '#fff',
};

const disabledButtonStyle: React.CSSProperties = {
  ...baseButtonStyle,
  background: '#9ca3af',
  color: '#fff',
  cursor: 'not-allowed',
};

const linkButtonStyle: React.CSSProperties = {
  ...baseButtonStyle,
  background: '#f97316',
  color: '#fff',
  textDecoration: 'none',
  display: 'inline-block',
};

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function HostBar({
  sessionId,
  phase,
  submittedCount = 0,
  totalCount = 0,
  ballotConfirmPending = false,
  canAdvance = false,
  onAdvanceToVoting,
  advancing = false,
  votedCount = 0,
  onTabulate,
  tabulating = false,
  onClose,
  closing = false,
}: HostBarProps) {
  return (
    <div style={barStyle}>
      <span style={labelStyle}>🎛️ Host</span>

      {phase === 'nominating' && (
        <>
          {ballotConfirmPending ? (
            <>
              <span style={{ color: '#92400e' }}>⚠️ Too many nominations —</span>
              <a href={`/app/session/${sessionId}`} style={linkButtonStyle}>
                Curate ballot →
              </a>
            </>
          ) : (
            <>
              <span style={{ color: '#92400e' }}>
                {submittedCount} of {totalCount} nominated
              </span>
              <button
                onClick={onAdvanceToVoting}
                disabled={!canAdvance || advancing}
                style={!canAdvance || advancing ? disabledButtonStyle : actionButtonStyle}
              >
                {advancing ? 'Starting…' : 'Start voting →'}
              </button>
            </>
          )}
        </>
      )}

      {phase === 'voting' && (
        <>
          <span style={{ color: '#92400e' }}>
            {votedCount} of {totalCount} voted
          </span>
          <button
            onClick={onTabulate}
            disabled={tabulating}
            style={tabulating ? disabledButtonStyle : actionButtonStyle}
          >
            {tabulating ? 'Tabulating…' : 'Tabulate results →'}
          </button>
        </>
      )}

      {phase === 'results' && (
        <button
          onClick={onClose}
          disabled={closing}
          style={closing ? disabledButtonStyle : actionButtonStyle}
        >
          {closing ? 'Closing…' : 'Close NomNomination'}
        </button>
      )}
    </div>
  );
}
