'use client';

interface HostBarProps {
  sessionId: string;
  phase: 'nominating' | 'voting' | 'results';
  submittedCount?: number;
  totalCount?: number;
  ballotConfirmPending?: boolean;
  canAdvance?: boolean;
  onAdvanceToVoting?: () => void;
  advancing?: boolean;
  votedCount?: number;
  onTabulate?: () => void;
  tabulating?: boolean;
  onClose?: () => void;
  closing?: boolean;
}

const actionBtn = 'px-3 py-1.5 rounded bg-brand-orange text-white font-semibold text-sm cursor-pointer border-none hover:bg-orange-600';
const disabledBtn = 'px-3 py-1.5 rounded bg-gray-400 text-white font-semibold text-sm cursor-not-allowed border-none';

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
    <div className="bg-brand-warm border-b-2 border-orange-200 px-5 py-2.5 flex items-center gap-4 flex-wrap text-sm">
      <span className="font-bold text-orange-700 flex-shrink-0">🎛️ Host</span>

      {phase === 'nominating' && (
        <>
          {ballotConfirmPending ? (
            <>
              <span className="text-amber-800">⚠️ Too many nominations —</span>
              <a href={`/app/session/${sessionId}`} className={`${actionBtn} no-underline inline-block`}>
                Curate ballot →
              </a>
            </>
          ) : (
            <>
              <span className="text-amber-800">
                {submittedCount} of {totalCount} nominated
              </span>
              <button
                onClick={onAdvanceToVoting}
                disabled={!canAdvance || advancing}
                className={!canAdvance || advancing ? disabledBtn : actionBtn}
              >
                {advancing ? 'Starting…' : 'Start voting →'}
              </button>
            </>
          )}
        </>
      )}

      {phase === 'voting' && (
        <>
          <span className="text-amber-800">{votedCount} of {totalCount} voted</span>
          <button
            onClick={onTabulate}
            disabled={tabulating}
            className={tabulating ? disabledBtn : actionBtn}
          >
            {tabulating ? 'Tabulating…' : 'Tabulate results →'}
          </button>
        </>
      )}

      {phase === 'results' && (
        <button
          onClick={onClose}
          disabled={closing}
          className={closing ? disabledBtn : actionBtn}
        >
          {closing ? 'Closing…' : 'Close NomNomination'}
        </button>
      )}
    </div>
  );
}
